export type ApiResult<T> = {
  ok: boolean;
  status: number;
  code?: string;
  data?: T;
  retryAfterSec?: number;
  error?: { code?: string; message?: string; upstream?: unknown };
};

export type SendOptions = { timeoutMs?: number; keepalive?: boolean };

export async function getJson<T = unknown>(
  path: string,
  options: { signal?: AbortSignal } = {},
): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      cache: "no-store",
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch {
    return { ok: false, status: 0, code: "network_failed" };
  }

  const payload = (await response.json().catch(() => null)) as
    | { error?: { code?: string; message?: string } }
    | T
    | null;

  if (!response.ok) {
    const error =
      payload && typeof payload === "object" && "error" in payload
        ? (payload as { error?: { code?: string; message?: string } }).error
        : undefined;
    return {
      ok: false,
      status: response.status,
      code: error?.code ?? "unknown",
      error,
    };
  }

  return { ok: true, status: response.status, data: (payload ?? undefined) as T };
}

async function sendJson<T = unknown>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body: unknown,
  options: SendOptions = {},
): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      ...(options.keepalive ? { keepalive: true } : {}),
      ...(options.timeoutMs ? { signal: AbortSignal.timeout(options.timeoutMs) } : {}),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      return { ok: false, status: 0, code: "timeout" };
    }
    return { ok: false, status: 0, code: "network_failed" };
  }

  const payload = (await response.json().catch(() => null)) as
    | { error?: { code?: string; message?: string; upstream?: unknown } }
    | T
    | null;

  if (!response.ok) {
    const error =
      payload && typeof payload === "object" && "error" in payload
        ? (payload as { error?: { code?: string; message?: string } }).error
        : undefined;
    const retryAfter = Number(response.headers.get("retry-after"));
    return {
      ok: false,
      status: response.status,
      code: error?.code ?? "unknown",
      error,
      retryAfterSec: Number.isFinite(retryAfter) ? retryAfter : undefined,
    };
  }

  return { ok: true, status: response.status, data: (payload ?? undefined) as T };
}

export function postJson<T = unknown>(path: string, body: unknown, options?: SendOptions) {
  return sendJson<T>("POST", path, body, options);
}

export function putJson<T = unknown>(path: string, body: unknown, options?: SendOptions) {
  return sendJson<T>("PUT", path, body, options);
}

export function deleteJson<T = unknown>(path: string, body: unknown = {}) {
  return sendJson<T>("DELETE", path, body);
}

export function postJsonKeepalive(path: string, body: unknown): void {
  try {
    void fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Ignore unload abort
  }
}

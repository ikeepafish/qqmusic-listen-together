import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";

export type ResolvedAddress = {
  address: string;
  family: 4 | 6;
};

export class NetError extends Error {
  readonly code: string;
  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "NetError";
    this.code = code;
  }
}

const QQ_HOST_SUFFIXES = [
  ".y.qq.com",
  "y.qq.com",
  ".qqmusic.qq.com",
  "qqmusic.qq.com",
  ".gtimg.cn",
  "gtimg.cn",
];

function isAllowedQqHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, "");
  return QQ_HOST_SUFFIXES.some((s) => (s.startsWith(".") ? lower.endsWith(s) : lower === s));
}

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function isPrivateIp(address: string): boolean {
  const clean = address.replace(/^\[|\]$/g, "").split("%")[0]!.toLowerCase();
  const ver = isIP(clean);
  if (ver === 4) return isPrivateIPv4(clean);
  if (ver !== 6) return true;
  if (clean === "::" || clean === "::1") return true;
  if (clean.startsWith("fe8") || clean.startsWith("fe9") || clean.startsWith("fea") || clean.startsWith("feb")) {
    return true; // fe80::/10 link-local
  }
  if (clean.startsWith("fc") || clean.startsWith("fd")) return true; // fc00::/7 ULA
  if (clean.startsWith("ff")) return true; // multicast
  if (clean.startsWith("::ffff:")) {
    const tail = clean.slice(7);
    if (isIP(tail) === 4) return isPrivateIPv4(tail);
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(tail);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1]!, 16);
      const lo = parseInt(hexMatch[2]!, 16);
      const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateIPv4(v4);
    }
    return true;
  }
  return false;
}

let customResolver: ((hostname: string) => Promise<ResolvedAddress[]>) | null = null;

export function _setDnsResolverForTest(fn?: (hostname: string) => Promise<ResolvedAddress[]>) {
  customResolver = fn ?? null;
}

export async function resolveSafely(
  hostname: string,
  options: { allowPrivate?: boolean } = {},
): Promise<ResolvedAddress[]> {
  const bare = hostname.replace(/^\[|\]$/g, "");
  const ipVer = isIP(bare);
  let resolved: ResolvedAddress[];
  if (ipVer === 4 || ipVer === 6) {
    resolved = [{ address: bare, family: ipVer }];
  } else if (customResolver) {
    resolved = await customResolver(bare);
  } else {
    const list = await dnsLookup(bare, { all: true, verbatim: true });
    resolved = list
      .filter((x): x is { address: string; family: 4 | 6 } => x.family === 4 || x.family === 6)
      .map((x) => ({ address: x.address, family: x.family }));
  }
  if (resolved.length === 0) {
    throw new NetError("dns_failed", "无法解析上游域名");
  }
  if (!options.allowPrivate) {
    for (const addr of resolved) {
      if (isPrivateIp(addr.address)) {
        throw new NetError("blocked_address", "目标地址不在允许访问的公网范围内");
      }
    }
  }
  return resolved;
}

export function checkUrl(
  input: string | URL,
  options: { credentialed: boolean; allowCustomHost?: boolean; allowPrivate?: boolean },
): URL {
  let url: URL;
  try {
    url = typeof input === "string" ? new URL(input) : new URL(input.toString());
  } catch (err) {
    throw new NetError("bad_url", "请求地址格式无效", { cause: err });
  }
  if (url.username || url.password) {
    throw new NetError("bad_url", "请求地址不允许包含账号密码");
  }
  const allowHttp = Boolean(options.allowCustomHost && options.allowPrivate && url.protocol === "http:");
  if (url.protocol !== "https:" && !allowHttp) {
    throw new NetError("bad_protocol", "出网请求仅允许 HTTPS");
  }
  if (!options.allowCustomHost && !isAllowedQqHost(url.hostname)) {
    throw new NetError("blocked_host", `域名不在允许列表中：${url.hostname}`);
  }
  return url;
}

const CREDENTIAL_HEADERS = [
  "authorization",
  "x-api-key",
  "api-key",
  "cookie",
  "proxy-authorization",
];

const REDIRECT_HEADERS = new Set([
  "accept",
  "accept-encoding",
  "accept-language",
  "content-type",
  "user-agent",
]);

export type SafeRequestOptions = {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  credentialed: boolean;
  /** Set true ONLY for user-configured Listen Model API endpoints. */
  allowCustomHost?: boolean;
  connectTimeoutMs?: number;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  signal?: AbortSignal;
};

export type SafeResponse = {
  status: number;
  headers: Record<string, string>;
  text: string;
  bytes: Buffer;
  url: string;
};

const DEFAULTS = {
  connectTimeoutMs: 10_000,
  timeoutMs: 30_000,
  maxBytes: 5 * 1024 * 1024,
  maxRedirects: 5,
};

function normalizeHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) out[key.toLowerCase()] = value;
  return out;
}

function connectOptions(
  url: URL,
  addresses: ResolvedAddress[],
  headers: Record<string, string>,
  method: string,
): https.RequestOptions {
  return {
    host: url.hostname.replace(/^\[|\]$/g, ""),
    port: url.port || (url.protocol === "https:" ? 443 : 80),
    path: `${url.pathname}${url.search}`,
    method,
    headers,
    agent: false,
    lookup(_hostname, lookupOptions, callback) {
      if (lookupOptions.all) {
        (callback as (err: null, addrs: ResolvedAddress[]) => void)(null, addresses);
        return;
      }
      const first = addresses[0]!;
      (callback as (err: null, address: string, family: number) => void)(
        null,
        first.address,
        first.family,
      );
    },
  };
}

export function planRedirect(
  current: URL,
  location: string,
  headers: Record<string, string>,
  options: { credentialed: boolean; allowCustomHost?: boolean; allowPrivate?: boolean },
  hasBody = false,
): { url: URL; headers: Record<string, string> } {
  let next: URL;
  try {
    next = new URL(location, current);
  } catch (err) {
    throw new NetError("bad_redirect", "无效的重定向地址", { cause: err });
  }
  if (current.protocol === "https:" && next.protocol !== "https:") {
    throw new NetError("bad_redirect", "禁止 HTTPS 降级重定向为 HTTP");
  }
  if (next.host !== current.host && hasBody) {
    throw new NetError("bad_redirect", "带请求体的请求禁止跨主机重定向");
  }
  const nextHeaders =
    next.host === current.host
      ? headers
      : Object.fromEntries(
          Object.entries(headers).filter(([key]) =>
            options.credentialed
              ? REDIRECT_HEADERS.has(key.toLowerCase())
              : !CREDENTIAL_HEADERS.includes(key.toLowerCase()),
          ),
        );
  return { url: checkUrl(next, options), headers: nextHeaders };
}

function requestOnce(
  url: URL,
  addresses: ResolvedAddress[],
  headers: Record<string, string>,
  options: {
    method: string;
    body?: string | Uint8Array;
    connectTimeoutMs: number;
    timeoutMs: number;
    maxBytes: number;
    signal?: AbortSignal;
  },
): Promise<{ status: number; headers: Record<string, string>; text: string; bytes: Buffer }> {
  const transport = url.protocol === "https:" ? https : http;

  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new NetError("aborted", "请求已取消"));
      return;
    }

    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(overall);
      options.signal?.removeEventListener("abort", onAbort);
      fn();
    };

    const request = transport.request(
      connectOptions(url, addresses, headers, options.method),
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;

        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > options.maxBytes) {
            response.destroy();
            request.destroy();
            finish(() => reject(new NetError("too_large", `上游响应超出 ${options.maxBytes} 字节限制`)));
            return;
          }
          chunks.push(chunk);
        });

        response.on("end", () => {
          const responseHeaders: Record<string, string> = {};
          for (const [key, value] of Object.entries(response.headers)) {
            if (value === undefined) continue;
            responseHeaders[key] = Array.isArray(value) ? value.join(", ") : value;
          }
          const bytes = Buffer.concat(chunks);
          finish(() =>
            resolve({
              status: response.statusCode ?? 0,
              headers: responseHeaders,
              text: bytes.toString("utf8"),
              bytes,
            }),
          );
        });

        response.on("error", (err) =>
          finish(() => reject(new NetError("connect_failed", "读取上游响应失败", { cause: err }))),
        );
      },
    );

    const onAbort = () => {
      request.destroy();
      finish(() => reject(new NetError("aborted", "请求已取消")));
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    const overall = setTimeout(() => {
      request.destroy();
      finish(() => reject(new NetError("timeout", "上游响应超时")));
    }, options.timeoutMs);

    request.setTimeout(options.connectTimeoutMs, () => {
      request.destroy();
      finish(() => reject(new NetError("timeout", "连接上游超时")));
    });

    request.on("error", (err) =>
      finish(() => reject(new NetError("connect_failed", "无法连接上游服务", { cause: err }))),
    );

    if (options.body !== undefined) request.write(options.body);
    request.end();
  });
}

/** DNS is not covered by the socket timeouts, so it gets the connect timeout of its own. */
async function resolveWithin(
  hostname: string,
  allowPrivate: boolean,
  ms: number,
): Promise<ResolvedAddress[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NetError("timeout", "解析上游域名超时")), ms);
  });
  try {
    return await Promise.race([resolveSafely(hostname, { allowPrivate }), late]);
  } finally {
    clearTimeout(timer);
  }
}

export async function safeRequest(
  input: string | URL,
  options: SafeRequestOptions,
): Promise<SafeResponse> {
  const allowPrivate = Boolean(
    options.allowCustomHost && process.env.ALLOW_PRIVATE_MODEL_URL === "1",
  );
  const maxRedirects = options.credentialed ? 0 : (options.maxRedirects ?? DEFAULTS.maxRedirects);
  const settings = {
    method: options.method ?? "GET",
    connectTimeoutMs: options.connectTimeoutMs ?? DEFAULTS.connectTimeoutMs,
    timeoutMs: options.timeoutMs ?? DEFAULTS.timeoutMs,
    maxBytes: options.maxBytes ?? DEFAULTS.maxBytes,
    body: options.body,
    signal: options.signal,
  };

  let url = checkUrl(input, {
    credentialed: options.credentialed,
    allowCustomHost: options.allowCustomHost,
    allowPrivate,
  });
  let headers = normalizeHeaders({
    "accept-encoding": "identity",
    ...(options.headers ?? {}),
  });

  for (let hop = 0; ; hop += 1) {
    const addresses = await resolveWithin(url.hostname, allowPrivate, settings.connectTimeoutMs);
    const response = await requestOnce(url, addresses, { ...headers, host: url.host }, settings);

    const location = response.headers.location;
    const isRedirect = response.status >= 300 && response.status < 400 && location !== undefined;

    if (!isRedirect) {
      return {
        status: response.status,
        headers: response.headers,
        text: response.text,
        bytes: response.bytes,
        url: url.toString(),
      };
    }

    if (hop >= maxRedirects) {
      throw new NetError("too_many_redirects", `重定向超过上限 (${maxRedirects})`);
    }

    const next = planRedirect(
      url,
      location,
      headers,
      { credentialed: options.credentialed, allowCustomHost: options.allowCustomHost, allowPrivate },
      settings.body !== undefined,
    );
    url = next.url;
    headers = next.headers;
  }
}

/* ───────── Streaming Outbound Requests (Audio Stream Proxy) ───────── */

export type SafeStreamOptions = Omit<SafeRequestOptions, "timeoutMs" | "body"> & {
  body?: string;
  idleTimeoutMs?: number;
  onConnected?: () => void;
};

export type SafeStream = {
  status: number;
  headers: Record<string, string>;
  url: string;
  body: AsyncIterable<Buffer>;
  text: () => Promise<string>;
  close: () => void;
};

const STREAM_DEFAULTS = {
  idleTimeoutMs: 90_000,
  maxBytes: 32 * 1024 * 1024,
};

type StreamSettings = {
  method: string;
  body?: string;
  connectTimeoutMs: number;
  idleTimeoutMs: number;
  onConnected?: () => void;
  maxBytes: number;
  signal?: AbortSignal;
};

function wrapResponse(
  response: http.IncomingMessage,
  request: http.ClientRequest,
  settings: StreamSettings,
  cleanup: () => void,
): Omit<SafeStream, "url"> {
  const responseHeaders: Record<string, string> = {};
  for (const [key, value] of Object.entries(response.headers)) {
    if (value === undefined) continue;
    responseHeaders[key] = Array.isArray(value) ? value.join(", ") : value;
  }

  response.on("error", () => {});

  const close = () => {
    cleanup();
    response.destroy();
    request.destroy();
  };

  async function* body(): AsyncGenerator<Buffer> {
    let size = 0;
    try {
      for await (const chunk of response) {
        const buffer = chunk as Buffer;
        size += buffer.length;
        if (size > settings.maxBytes) {
          throw new NetError("too_large", `上游流超出 ${settings.maxBytes} 字节限制`);
        }
        yield buffer;
      }
    } catch (err) {
      if (err instanceof NetError) throw err;
      throw new NetError("connect_failed", "读取上游流失败", { cause: err });
    } finally {
      close();
    }
  }

  const iterable = body();

  return {
    status: response.statusCode ?? 0,
    headers: responseHeaders,
    body: iterable,
    async text() {
      const chunks: Buffer[] = [];
      for await (const chunk of iterable) chunks.push(chunk);
      return Buffer.concat(chunks).toString("utf8");
    },
    close,
  };
}

function streamOnce(
  url: URL,
  addresses: ResolvedAddress[],
  headers: Record<string, string>,
  settings: StreamSettings,
): Promise<Omit<SafeStream, "url">> {
  const transport = url.protocol === "https:" ? https : http;

  return new Promise((resolve, reject) => {
    if (settings.signal?.aborted) {
      reject(new NetError("aborted", "请求已取消"));
      return;
    }

    let response: http.IncomingMessage | null = null;
    let settled = false;

    const request = transport.request(
      connectOptions(url, addresses, headers, settings.method),
      (res) => {
        response = res;
        settled = true;
        resolve(wrapResponse(res, request, settings, cleanup));
      },
    );

    const fail = (err: NetError) => {
      if (response) {
        response.destroy(err);
      } else if (!settled) {
        settled = true;
        request.destroy();
        cleanup();
        reject(err);
      }
    };

    const connectTimer = setTimeout(
      () => fail(new NetError("timeout", "连接上游超时")),
      settings.connectTimeoutMs,
    );
    request.on("socket", (socket) => {
      socket.once(url.protocol === "https:" ? "secureConnect" : "connect", () => {
        clearTimeout(connectTimer);
        settings.onConnected?.();
      });
    });

    request.setTimeout(settings.idleTimeoutMs, () =>
      fail(new NetError("timeout", "上游连接空闲超时")),
    );

    const onAbort = () => fail(new NetError("aborted", "请求已取消"));
    settings.signal?.addEventListener("abort", onAbort, { once: true });

    function cleanup() {
      clearTimeout(connectTimer);
      settings.signal?.removeEventListener("abort", onAbort);
    }

    request.on("error", (err) => {
      if (err instanceof NetError) return fail(err);
      fail(new NetError("connect_failed", "无法连接上游服务", { cause: err }));
    });

    if (settings.body !== undefined) request.write(settings.body);
    request.end();
  });
}

export async function safeStream(
  input: string | URL,
  options: SafeStreamOptions,
): Promise<SafeStream> {
  const allowPrivate = Boolean(
    options.allowCustomHost && process.env.ALLOW_PRIVATE_MODEL_URL === "1",
  );
  const settings: StreamSettings = {
    method: options.method ?? "GET",
    body: options.body,
    connectTimeoutMs: options.connectTimeoutMs ?? DEFAULTS.connectTimeoutMs,
    idleTimeoutMs: options.idleTimeoutMs ?? STREAM_DEFAULTS.idleTimeoutMs,
    maxBytes: options.maxBytes ?? STREAM_DEFAULTS.maxBytes,
    signal: options.signal,
    onConnected: options.onConnected,
  };
  const maxRedirects = options.credentialed ? 0 : (options.maxRedirects ?? DEFAULTS.maxRedirects);

  let url = checkUrl(input, {
    credentialed: options.credentialed,
    allowCustomHost: options.allowCustomHost,
    allowPrivate,
  });
  let headers = normalizeHeaders({
    "accept-encoding": "identity",
    ...(options.headers ?? {}),
  });

  for (let hop = 0; ; hop += 1) {
    const addresses = await resolveWithin(url.hostname, allowPrivate, settings.connectTimeoutMs);
    const response = await streamOnce(url, addresses, { ...headers, host: url.host }, settings);

    const location = response.headers.location;
    const isRedirect = response.status >= 300 && response.status < 400 && location !== undefined;

    if (!isRedirect) return { ...response, url: url.toString() };

    response.close();

    if (hop >= maxRedirects) {
      throw new NetError("too_many_redirects", `重定向超过上限 (${maxRedirects})`);
    }

    const next = planRedirect(
      url,
      location,
      headers,
      { credentialed: options.credentialed, allowCustomHost: options.allowCustomHost, allowPrivate },
      settings.body !== undefined,
    );
    url = next.url;
    headers = next.headers;
  }
}

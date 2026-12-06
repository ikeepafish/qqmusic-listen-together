import { Hono } from "hono";
import { getDb } from "../../lib/db.ts";
import { getMcpKeySummaries, rotateMcpKey } from "../../lib/secrets.ts";
import { accountExpiry, hasAutoRenewal } from "../../lib/una-aure/account.ts";
import { isAutoEarEnabled, setAutoEarEnabled } from "../../lib/una-aure/ear.ts";
import {
  getListenModelConfig,
  saveListenModelConfig,
  type ListenModelKind,
} from "../../lib/una-aure/ear-model.ts";
import { emitUnaEvent } from "../../lib/una-aure/events.ts";
import {
  getDisplayNames,
  getPublicUrl,
  setDisplayNames,
  setPublicUrl,
} from "../../lib/una-aure/store.ts";
import { closeMcpSessions } from "../mcp.ts";

export const settingsRoutes = new Hono();

function snapshot() {
  const db = getDb();
  const names = getDisplayNames(db);
  const expires = accountExpiry(db);
  const mcpKeys = getMcpKeySummaries(db);
  return {
    userName: names.userName,
    aiName: names.aiName,
    publicUrl: getPublicUrl(db),
    autoEar: isAutoEarEnabled(db),
    qqExpires: expires,
    qqAutoRenew: hasAutoRenewal(db),
    mcpKeys: {
      bearerMask: mcpKeys.bearer.mask,
      bearerUpdatedAt: mcpKeys.bearer.updatedAt,
      pathMask: mcpKeys.path.mask,
      pathUpdatedAt: mcpKeys.path.updatedAt,
    },
    listenModel: getListenModelConfig(db),
  };
}

settingsRoutes.get("/", (c) => {
  return c.json(snapshot(), 200, { "Cache-Control": "no-store" });
});

settingsRoutes.post("/", async (c) => {
  let body: Record<string, unknown> | null = null;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }
  if (!body || typeof body !== "object") {
    return c.json({ error: { code: "bad_input", message: "请求格式有误" } }, 400);
  }
  const db = getDb();

  if (body.action === "profile") {
    setDisplayNames(db, {
      userName: typeof body.userName === "string" ? body.userName : undefined,
      aiName: typeof body.aiName === "string" ? body.aiName : undefined,
    });
    if (typeof body.publicUrl === "string") {
      setPublicUrl(db, body.publicUrl);
    }
    if (typeof body.autoEar === "boolean") {
      setAutoEarEnabled(db, body.autoEar);
    }
    emitUnaEvent("all");
    return c.json({ ok: true, settings: snapshot() });
  }

  if (body.action === "listen-model") {
    const kind: ListenModelKind | undefined =
      body.kind === "openai" || body.kind === "gemini" ? body.kind : undefined;
    saveListenModelConfig(db, {
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
      kind,
      baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : undefined,
      model: typeof body.model === "string" ? body.model : undefined,
      apiKey:
        body.clearKey === true
          ? null
          : typeof body.apiKey === "string" && body.apiKey.trim()
            ? body.apiKey
            : undefined,
    });
    return c.json({ ok: true, settings: snapshot() });
  }

  if (body.action === "rotate-mcp-key") {
    const kind = body.kind === "bearer" || body.kind === "path" ? body.kind : null;
    if (!kind) {
      return c.json({ error: { code: "bad_input", message: "请指定密钥类型" } }, 400);
    }
    const rotated = rotateMcpKey(kind, db);
    await closeMcpSessions(kind);
    return c.json(
      {
        ok: true,
        kind,
        /** Returned ONCE upon generation/rotation so the user can copy it on screen. */
        secret: rotated.secret,
        mask: rotated.mask,
        settings: snapshot(),
      },
      200,
      { "Cache-Control": "no-store" },
    );
  }

  return c.json({ error: { code: "bad_input", message: "未知设置操作" } }, 400);
});

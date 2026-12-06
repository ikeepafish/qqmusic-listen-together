import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import type { HttpBindings } from "@hono/node-server";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";

import { getDb } from "../lib/db.ts";
import { ensureMcpKeys } from "../lib/secrets.ts";
import {
  checkLoginRateLimit,
  checkSetupCode,
  clearLoginFailures,
  clientIp,
  createSession,
  getSessionCookie,
  initPassword,
  isPasswordInitialized,
  isValidSession,
  makeLogoutSetCookie,
  makeSessionSetCookie,
  recordLoginFailure,
  requireWebAuth,
  revokeAllOtherSessions,
  revokeSession,
  setPassword,
  verifyPassword,
} from "./auth.ts";
import { mountMcpRoutes } from "./mcp.ts";
import { debugRoutes } from "./routes/debug.ts";
import { eventsRoutes } from "./routes/events.ts";
import { settingsRoutes } from "./routes/settings.ts";
import { unaAureRoutes } from "./routes/una-aure.ts";

/**
 * Redacts URL path secrets so access logs NEVER contain `/mcp/<secret>`, `/sse/<secret>`,
 * or `/messages/<secret>`.
 */
export function redactPathForLog(pathname: string): string {
  return pathname.replace(/^\/(mcp|sse|messages)\/[^/?#]+/, "/$1/[REDACTED]");
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

async function tryServeStaticFile(rootDir: string, reqPath: string): Promise<Response | null> {
  const safeRel = normalize(decodeURIComponent(reqPath)).replace(/^(\.\.(\/|\\|$))+/, "");
  const fullPath = resolve(rootDir, "." + (safeRel.startsWith("/") || safeRel.startsWith("\\") ? safeRel : "/" + safeRel));
  const resolvedRoot = resolve(rootDir);
  if (!fullPath.startsWith(resolvedRoot)) return null;
  try {
    const st = await stat(fullPath);
    if (!st.isFile()) return null;
    const ext = extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const immutable = ext === ".woff2" || reqPath.startsWith("/assets/");
    const bytes = await readFile(fullPath);
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "public, max-age=300",
      },
    });
  } catch {
    return null;
  }
}

export type AppOptions = {
  onAccessLog?: (line: string) => void;
};

export function createApp(options: AppOptions = {}): Hono<{ Bindings: HttpBindings }> {
  const app = new Hono<{ Bindings: HttpBindings }>();

  // Ensure DB & MCP keys exist
  ensureMcpKeys(getDb());

  // Security headers & redacted access logging
  app.use("*", async (c, next) => {
    const start = Date.now();
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");

    if (options.onAccessLog || process.env.ACCESS_LOG === "1") {
      const url = new URL(c.req.url);
      const safePath = redactPathForLog(url.pathname);
      const line = `${c.req.method} ${safePath} ${c.res.status} ${Date.now() - start}ms`;
      if (options.onAccessLog) options.onAccessLog(line);
      else console.info(`[audimus:http] ${line}`);
    }
  });

  // Request body caps, enforced on the actual bytes (also without Content-Length). The login /
  // setup endpoints are reachable without a session, so they get a tiny cap; MCP messages use
  // the same 4 MB the MCP SDK applies to legacy SSE.
  const tooLarge = (c: { json: (b: unknown, s: 413) => Response }) =>
    c.json({ error: { code: "payload_too_large", message: "请求太大" } }, 413);
  app.use("/api/auth/*", bodyLimit({ maxSize: 16 * 1024, onError: tooLarge }));
  app.use("*", bodyLimit({ maxSize: 4 * 1024 * 1024, onError: tooLarge }));

  // Health probe (no secrets)
  app.get("/api/health", (c) => c.json({ ok: true }));

  // Web authentication endpoints
  app.get("/api/auth/status", (c) => {
    const db = getDb();
    const initialized = isPasswordInitialized(db);
    const authenticated = initialized && isValidSession(getSessionCookie(c), db);
    return c.json({ initialized, authenticated }, 200, { "Cache-Control": "no-store" });
  });

  app.post("/api/auth/setup", async (c) => {
    const db = getDb();
    if (isPasswordInitialized(db)) {
      return c.json({ error: { code: "already_initialized", message: "密码已设置，请直接登录" } }, 409);
    }
    const ip = clientIp(c);
    if (!checkLoginRateLimit(ip)) {
      return c.json({ error: { code: "rate_limited", message: "尝试次数过多，请稍后再试" } }, 429);
    }
    let body: { password?: unknown; setupCode?: unknown } | null = null;
    try {
      body = (await c.req.json()) as { password?: unknown; setupCode?: unknown };
    } catch {
      body = null;
    }
    if (!checkSetupCode(String(body?.setupCode ?? ""), db)) {
      recordLoginFailure(ip);
      return c.json({ error: { code: "bad_setup_code", message: "设置码不对，在服务器日志里查看" } }, 403);
    }
    try {
      if (!initPassword(String(body?.password ?? ""), db)) {
        return c.json({ error: { code: "already_initialized", message: "密码已设置，请直接登录" } }, 409);
      }
      clearLoginFailures(ip);
      const token = createSession(db);
      c.header("Set-Cookie", makeSessionSetCookie(c, token));
      return c.json({ ok: true });
    } catch (err) {
      return c.json(
        { error: { code: "bad_password", message: err instanceof Error ? err.message : "密码无效" } },
        400,
      );
    }
  });

  app.post("/api/auth/login", async (c) => {
    const db = getDb();
    if (!isPasswordInitialized(db)) {
      return c.json({ error: { code: "not_initialized", message: "请先设置初始密码" } }, 400);
    }
    const ip = clientIp(c);
    if (!checkLoginRateLimit(ip)) {
      return c.json({ error: { code: "rate_limited", message: "尝试次数过多，请稍后再试" } }, 429);
    }
    let body: { password?: unknown } | null = null;
    try {
      body = (await c.req.json()) as { password?: unknown };
    } catch {
      body = null;
    }
    if (!verifyPassword(String(body?.password ?? ""), db)) {
      recordLoginFailure(ip);
      return c.json({ error: { code: "invalid_credentials", message: "密码不正确" } }, 401);
    }
    clearLoginFailures(ip);
    const token = createSession(db);
    c.header("Set-Cookie", makeSessionSetCookie(c, token));
    return c.json({ ok: true });
  });

  app.post("/api/auth/logout", (c) => {
    revokeSession(getSessionCookie(c), getDb());
    c.header("Set-Cookie", makeLogoutSetCookie(c));
    return c.json({ ok: true });
  });

  app.post("/api/auth/password", requireWebAuth, async (c) => {
    const db = getDb();
    let body: { currentPassword?: unknown; newPassword?: unknown } | null = null;
    try {
      body = (await c.req.json()) as { currentPassword?: unknown; newPassword?: unknown };
    } catch {
      body = null;
    }
    if (!verifyPassword(String(body?.currentPassword ?? ""), db)) {
      return c.json({ error: { code: "invalid_credentials", message: "当前密码不正确" } }, 401);
    }
    try {
      setPassword(String(body?.newPassword ?? ""), db);
      const token = getSessionCookie(c);
      if (token) revokeAllOtherSessions(token, db);
      return c.json({ ok: true });
    } catch (err) {
      return c.json(
        { error: { code: "bad_password", message: err instanceof Error ? err.message : "新密码无效" } },
        400,
      );
    }
  });

  // Protected Web Player & Settings routes
  app.use("/api/una-aure", requireWebAuth);
  app.use("/api/una-aure/*", requireWebAuth);
  app.route("/api/una-aure", unaAureRoutes);

  app.use("/api/settings", requireWebAuth);
  app.use("/api/settings/*", requireWebAuth);
  app.route("/api/settings", settingsRoutes);

  app.use("/api/events", requireWebAuth);
  app.route("/api/events", eventsRoutes);

  app.use("/api/debug/*", requireWebAuth);
  app.route("/api/debug", debugRoutes);

  // MCP routes (Streamable HTTP + Legacy SSE, Bearer + URL Path Secret)
  mountMcpRoutes(app);

  // Static files & SPA fallback
  const publicDir = join(process.cwd(), "public");
  const distClientDir = join(process.cwd(), "dist", "client");

  app.get("*", async (c) => {
    const pathname = new URL(c.req.url).pathname;
    if (pathname.startsWith("/api/")) {
      return c.json({ error: { code: "not_found", message: "Not Found" } }, 404);
    }

    if (existsSync(distClientDir)) {
      const fromDist = await tryServeStaticFile(distClientDir, pathname);
      if (fromDist) return fromDist;
    }
    if (existsSync(publicDir)) {
      const fromPublic = await tryServeStaticFile(publicDir, pathname);
      if (fromPublic) return fromPublic;
    }

    const indexHtml = join(distClientDir, "index.html");
    if (existsSync(indexHtml)) {
      const html = await readFile(indexHtml);
      return new Response(new Uint8Array(html), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-cache",
        },
      });
    }

    return c.text("Audimus server is running. Build frontend with `npm run build` or use `npm run dev`.", 200);
  });

  return app;
}

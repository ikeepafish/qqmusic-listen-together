import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../lib/db.ts";
import { nowMs } from "../lib/time.ts";

const COOKIE_NAME = "audimus_sid";
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const SCRYPT_OPTS = { N: 16384, r: 8, p: 1 };

const loginFailures = new Map<string, { count: number; resetAt: number }>();

function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

function isSecureRequest(c: Context): boolean {
  const proto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (proto === "https") return true;
  try {
    return new URL(c.req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function isPasswordInitialized(db: DatabaseSync = getDb()): boolean {
  const row = db.prepare("SELECT id FROM auth_user WHERE id = 1").get() as { id: number } | undefined;
  return Boolean(row);
}

export function setPassword(password: string, db: DatabaseSync = getDb()): void {
  if (typeof password !== "string" || password.length < 6 || password.length > 200) {
    throw new Error("密码长度需在 6 到 200 位之间");
  }
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, SCRYPT_OPTS);
  db.prepare(
    `INSERT INTO auth_user (id, salt, hash, updated_at)
     VALUES (1, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET salt = excluded.salt, hash = excluded.hash, updated_at = excluded.updated_at`,
  ).run(salt, hash, nowMs());
}

export function verifyPassword(password: string, db: DatabaseSync = getDb()): boolean {
  if (typeof password !== "string" || !password || password.length > 200) return false;
  const row = db.prepare("SELECT salt, hash FROM auth_user WHERE id = 1").get() as
    | { salt: Uint8Array; hash: Uint8Array }
    | undefined;
  if (!row) return false;
  const derived = scryptSync(password, row.salt, 64, SCRYPT_OPTS);
  const expected = Buffer.from(row.hash);
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export function createSession(db: DatabaseSync = getDb()): string {
  const now = nowMs();
  db.prepare("DELETE FROM auth_session WHERE expires_at <= ?").run(now);
  const token = randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO auth_session (token_hash, created_at, expires_at) VALUES (?, ?, ?)").run(
    hashSessionToken(token),
    now,
    now + SESSION_TTL_MS,
  );
  return token;
}

export function revokeSession(token: string | undefined, db: DatabaseSync = getDb()): void {
  if (!token) return;
  db.prepare("DELETE FROM auth_session WHERE token_hash = ?").run(hashSessionToken(token));
}

export function revokeAllOtherSessions(keepToken: string, db: DatabaseSync = getDb()): void {
  db.prepare("DELETE FROM auth_session WHERE token_hash != ?").run(hashSessionToken(keepToken));
}

export function isValidSession(token: string | undefined, db: DatabaseSync = getDb()): boolean {
  if (!token || token.length < 16 || token.length > 128) return false;
  const row = db
    .prepare("SELECT expires_at FROM auth_session WHERE token_hash = ?")
    .get(hashSessionToken(token)) as { expires_at: number } | undefined;
  if (!row) return false;
  if (row.expires_at <= nowMs()) {
    db.prepare("DELETE FROM auth_session WHERE token_hash = ?").run(hashSessionToken(token));
    return false;
  }
  return true;
}

export function getSessionCookie(c: Context): string | undefined {
  return parseCookies(c.req.header("cookie"))[COOKIE_NAME];
}

export function makeSessionSetCookie(c: Context, token: string): string {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const secure = isSecureRequest(c) ? "; Secure" : "";
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function makeLogoutSetCookie(c: Context): string {
  const secure = isSecureRequest(c) ? "; Secure" : "";
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function clientIp(c: Context): string {
  const xff = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  return xff || c.req.header("x-real-ip")?.trim() || "local";
}

export function checkLoginRateLimit(ip: string): boolean {
  const now = nowMs();
  const entry = loginFailures.get(ip);
  if (!entry || entry.resetAt <= now) return true;
  return entry.count < 10;
}

export function recordLoginFailure(ip: string): void {
  const now = nowMs();
  const entry = loginFailures.get(ip);
  if (!entry || entry.resetAt <= now) {
    loginFailures.set(ip, { count: 1, resetAt: now + 5 * 60_000 });
    return;
  }
  entry.count += 1;
}

export function clearLoginFailures(ip: string): void {
  loginFailures.delete(ip);
}

export const requireWebAuth: MiddlewareHandler = async (c, next) => {
  const token = getSessionCookie(c);
  if (!isValidSession(token)) {
    return c.json(
      {
        error: {
          code: "unauthorized",
          message: isPasswordInitialized() ? "请先登录" : "请先设置访问密码",
        },
      },
      401,
    );
  }
  await next();
};

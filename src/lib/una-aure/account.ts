import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../db.ts";
import { putCredential, revealCredential } from "../secrets.ts";
import { nowMs } from "../time.ts";

export type RenewalGrant = {
  openid: string;
  accessToken: string;
  refreshToken: string;
  accessExpires: number;
  refreshKey?: string;
};

export type Account = {
  fields: Record<string, string>;
  expires: number;
  grant?: RenewalGrant;
};

const renewBefore = 12 * 60 * 60 * 1000;
const retryAfter = 30 * 60 * 1000;

export const accountLocation = {
  ownerKind: "una-aure",
  ownerId: "qqmusic",
  field: "web",
};

const allowed = new Set([
  "uin",
  "qqmusic_uin",
  "qm_keyst",
  "qqmusic_key",
  "tmeLoginType",
  "login_type",
  "wxuin",
  "euin",
]);

export function parseAccount(rows: unknown): Account {
  if (!Array.isArray(rows) || rows.length > 512) throw Error("登录文件格式有误");
  const fields: Record<string, string> = {};
  const expiry: number[] = [];
  const refresh: Record<string, string> = {};
  const grantFields = [
    "psrf_qqopenid",
    "psrf_qqaccess_token",
    "psrf_qqrefresh_token",
    "psrf_access_token_expiresAt",
  ];
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const item = r as Record<string, unknown>;
    if (!["qq.com", ".qq.com", "y.qq.com", ".y.qq.com"].includes(String(item.domain || ""))) continue;
    if (
      typeof item.value !== "string" ||
      !/^[!-~]{1,8192}$/.test(item.value) ||
      item.value.includes(";")
    ) {
      continue;
    }
    const name = String(item.name || "");
    if (grantFields.includes(name)) {
      refresh[name] = item.value;
      continue;
    }
    if (!allowed.has(name)) continue;
    fields[name] = item.value;
    if (
      ["qm_keyst", "qqmusic_key"].includes(name) &&
      Number.isFinite(Number(item.expirationDate)) &&
      Number(item.expirationDate) > 0
    ) {
      expiry.push(Number(item.expirationDate) * 1000);
    }
  }
  if (!(fields.qm_keyst || fields.qqmusic_key)) throw Error("缺少 QQ 音乐登录态");
  const grant: RenewalGrant = {
    openid: refresh.psrf_qqopenid || "",
    accessToken: refresh.psrf_qqaccess_token || "",
    refreshToken: refresh.psrf_qqrefresh_token || "",
    accessExpires: Number(refresh.psrf_access_token_expiresAt),
  };
  const canRenew =
    Number(fields.tmeLoginType || 2) === 2 &&
    Boolean(grant.openid) &&
    Boolean(grant.accessToken) &&
    Boolean(grant.refreshToken) &&
    Number.isSafeInteger(grant.accessExpires) &&
    grant.accessExpires > 0;
  return {
    fields,
    ...(canRenew ? { grant } : {}),
    expires: expiry.length ? Math.min(...expiry) : nowMs() + 72 * 3600000,
  };
}

export function loadAccount(db: DatabaseSync = getDb()): Account | null {
  const raw = revealCredential(accountLocation, db);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Account;
  } catch {
    return null;
  }
}

export function hasAutoRenewal(db: DatabaseSync = getDb()): boolean {
  const row = db.prepare("SELECT id FROM renewal WHERE id = 1").get() as { id: number } | undefined;
  return Boolean(row);
}

export function claimRenewal(at = nowMs(), db: DatabaseSync = getDb()): string | null {
  const ticket = randomUUID();
  const { changes } = db
    .prepare(
      `UPDATE renewal
          SET ticket = ?, next_try = ?
        WHERE id = 1
          AND next_try <= ?
          AND EXISTS (SELECT 1 FROM account_status WHERE id = 1 AND expires <= ?)`,
    )
    .run(ticket, at + retryAfter, at, at + renewBefore);
  return changes ? ticket : null;
}

export function saveAccount(
  account: Account,
  ticket?: string,
  db: DatabaseSync = getDb(),
): boolean {
  const expires = Math.floor(account.expires);
  db.exec("BEGIN IMMEDIATE");
  try {
    if (ticket !== undefined) {
      const current = db.prepare("SELECT ticket FROM renewal WHERE id = 1").get() as
        | { ticket: string }
        | undefined;
      if (current?.ticket !== ticket) {
        db.exec("ROLLBACK");
        return false;
      }
    }
    putCredential(accountLocation, JSON.stringify(account), db);
    db.prepare("INSERT OR REPLACE INTO account_status VALUES(1, ?)").run(expires);
    if (account.grant) {
      db.prepare("INSERT OR REPLACE INTO renewal(id, next_try, ticket) VALUES(1, ?, ?)").run(
        expires - renewBefore,
        "",
      );
    } else {
      db.exec("DELETE FROM renewal WHERE id = 1");
    }
    db.exec("COMMIT");
    return true;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function accountExpiry(db: DatabaseSync = getDb()): number {
  const row = db.prepare("SELECT expires FROM account_status WHERE id = 1").get() as
    | { expires: number }
    | undefined;
  return Number(row?.expires || 0);
}

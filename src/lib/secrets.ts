import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { dataDir, getDb } from "./db.ts";
import { nowMs } from "./time.ts";

export type SecretLocation = {
  ownerKind: string;
  ownerId: string;
  field: string;
};

type CredentialRow = {
  id: string;
  key_version: number;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
  tag: Uint8Array;
  mask: string;
  created_at: number;
  updated_at: number;
};

export type CredentialSummary = {
  ownerKind: string;
  ownerId: string;
  field: string;
  mask: string;
  updatedAt: number;
};

function parseKeyString(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  const b64 = Buffer.from(trimmed, "base64");
  if (b64.length === 32) return b64;
  return createHash("sha256").update(trimmed, "utf8").digest();
}

function loadMasterKey(): Buffer {
  const envKey = process.env.MASTER_KEY?.trim();
  if (envKey) return parseKeyString(envKey);

  const keyFile = join(dataDir(), "master.key");
  if (existsSync(keyFile)) {
    const content = readFileSync(keyFile, "utf8").trim();
    if (content) return parseKeyString(content);
  }

  const generated = randomBytes(32).toString("hex");
  writeFileSync(keyFile, `${generated}\n`, { mode: 0o600 });
  try {
    chmodSync(keyFile, 0o600);
  } catch {
    // Ignore chmod limitations on Windows
  }
  return Buffer.from(generated, "hex");
}

function aadFor(where: SecretLocation): Buffer {
  return Buffer.from(`${where.ownerKind}:${where.ownerId}:${where.field}`, "utf8");
}

export function maskSecret(secret: string): string {
  const s = secret.trim();
  if (s.length <= 8) return "••••••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function seal(plaintext: string, where: SecretLocation) {
  const key = loadMasterKey();
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(aadFor(where));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { keyVersion: 1, nonce, ciphertext, tag };
}

function open(
  row: { nonce: Uint8Array; ciphertext: Uint8Array; tag: Uint8Array },
  where: SecretLocation,
): string | null {
  try {
    const key = loadMasterKey();
    const decipher = createDecipheriv("aes-256-gcm", key, row.nonce);
    decipher.setAAD(aadFor(where));
    decipher.setAuthTag(row.tag);
    const out = Buffer.concat([decipher.update(row.ciphertext), decipher.final()]);
    return out.toString("utf8");
  } catch {
    return null;
  }
}

function selectRow(where: SecretLocation, database: DatabaseSync = getDb()): CredentialRow | undefined {
  return database
    .prepare(
      `SELECT id, key_version, nonce, ciphertext, tag, mask, created_at, updated_at
         FROM credential
        WHERE owner_kind = ? AND owner_id = ? AND field = ?`,
    )
    .get(where.ownerKind, where.ownerId, where.field) as CredentialRow | undefined;
}

export function putCredential(
  where: SecretLocation,
  plaintext: string,
  database: DatabaseSync = getDb(),
): string {
  const secret = plaintext.trim();
  if (!secret) throw new Error("凭据不能为空");

  const sealed = seal(secret, where);
  const mask = maskSecret(secret);
  const now = nowMs();

  database
    .prepare(
      `INSERT INTO credential
         (id, owner_kind, owner_id, field, key_version, nonce, ciphertext, tag, mask, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (owner_kind, owner_id, field) DO UPDATE SET
         key_version = excluded.key_version,
         nonce       = excluded.nonce,
         ciphertext  = excluded.ciphertext,
         tag         = excluded.tag,
         mask        = excluded.mask,
         updated_at  = excluded.updated_at`,
    )
    .run(
      randomUUID(),
      where.ownerKind,
      where.ownerId,
      where.field,
      sealed.keyVersion,
      sealed.nonce,
      sealed.ciphertext,
      sealed.tag,
      mask,
      now,
      now,
    );

  return mask;
}

export function hasCredential(where: SecretLocation, database: DatabaseSync = getDb()): boolean {
  return selectRow(where, database) !== undefined;
}

export function getCredentialSummary(
  where: SecretLocation,
  database: DatabaseSync = getDb(),
): CredentialSummary | null {
  const row = selectRow(where, database);
  if (!row) return null;
  return {
    ownerKind: where.ownerKind,
    ownerId: where.ownerId,
    field: where.field,
    mask: row.mask,
    updatedAt: row.updated_at,
  };
}

export function revealCredential(
  where: SecretLocation,
  database: DatabaseSync = getDb(),
): string | null {
  const row = selectRow(where, database);
  if (!row) return null;
  return open(row, where);
}

export function deleteCredential(where: SecretLocation, database: DatabaseSync = getDb()): boolean {
  const res = database
    .prepare(`DELETE FROM credential WHERE owner_kind = ? AND owner_id = ? AND field = ?`)
    .run(where.ownerKind, where.ownerId, where.field);
  return Number(res.changes) > 0;
}

/* ───────── MCP Dual Auth Keys (Bearer + URL Path Secret) ───────── */

const MCP_BEARER_LOC: SecretLocation = { ownerKind: "mcp", ownerId: "auth", field: "bearer" };
const MCP_PATH_LOC: SecretLocation = { ownerKind: "mcp", ownerId: "auth", field: "path" };

function generateMcpSecret(): string {
  return randomBytes(32).toString("base64url");
}

function constantTimeEquals(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  const a = createHash("sha256").update(candidate, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b) && candidate.length === expected.length;
}

/**
 * Ensures both MCP keys exist on startup. Returns initial plaintext keys ONLY if newly generated
 * on first launch so startup logs or tests can inspect/bootstrap if needed.
 */
export function ensureMcpKeys(database: DatabaseSync = getDb()): {
  bearerCreated?: string;
  pathCreated?: string;
  bearerSummary: CredentialSummary;
  pathSummary: CredentialSummary;
} {
  let bearerCreated: string | undefined;
  let pathCreated: string | undefined;
  if (!hasCredential(MCP_BEARER_LOC, database)) {
    bearerCreated = generateMcpSecret();
    putCredential(MCP_BEARER_LOC, bearerCreated, database);
  }
  if (!hasCredential(MCP_PATH_LOC, database)) {
    pathCreated = generateMcpSecret();
    putCredential(MCP_PATH_LOC, pathCreated, database);
  }
  return {
    ...(bearerCreated ? { bearerCreated } : {}),
    ...(pathCreated ? { pathCreated } : {}),
    bearerSummary: getCredentialSummary(MCP_BEARER_LOC, database)!,
    pathSummary: getCredentialSummary(MCP_PATH_LOC, database)!,
  };
}

export function rotateMcpKey(
  kind: "bearer" | "path",
  database: DatabaseSync = getDb(),
): { secret: string; mask: string } {
  const loc = kind === "bearer" ? MCP_BEARER_LOC : MCP_PATH_LOC;
  const secret = generateMcpSecret();
  const mask = putCredential(loc, secret, database);
  return { secret, mask };
}

export function getMcpKeySummaries(database: DatabaseSync = getDb()) {
  ensureMcpKeys(database);
  return {
    bearer: getCredentialSummary(MCP_BEARER_LOC, database)!,
    path: getCredentialSummary(MCP_PATH_LOC, database)!,
  };
}

export function verifyMcpBearer(token: string | null | undefined, database: DatabaseSync = getDb()): boolean {
  if (!token) return false;
  ensureMcpKeys(database);
  const expected = revealCredential(MCP_BEARER_LOC, database);
  return expected !== null && constantTimeEquals(token.trim(), expected);
}

export function verifyMcpPathSecret(secret: string | null | undefined, database: DatabaseSync = getDb()): boolean {
  if (!secret) return false;
  ensureMcpKeys(database);
  const expected = revealCredential(MCP_PATH_LOC, database);
  return expected !== null && constantTimeEquals(secret.trim(), expected);
}

/** Test-only helper to read active MCP keys in integration tests without exposing a web GET API. */
export function _revealMcpKeysForTest(database: DatabaseSync = getDb()): { bearer: string; path: string } {
  ensureMcpKeys(database);
  return {
    bearer: revealCredential(MCP_BEARER_LOC, database)!,
    path: revealCredential(MCP_PATH_LOC, database)!,
  };
}

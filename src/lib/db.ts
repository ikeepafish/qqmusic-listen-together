import { DatabaseSync, type StatementSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const BUSY_TIMEOUT_MS = 5_000;
const KEPT_STATEMENTS = 500;

export function dataDir(): string {
  const raw = process.env.DATA_DIR?.trim() || "./data";
  const dir = resolve(process.cwd(), raw);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function dbPath(): string {
  return join(dataDir(), "audimus.sqlite");
}

const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE IF NOT EXISTS db_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS auth_user (
    id INTEGER PRIMARY KEY,
    salt BLOB NOT NULL,
    hash BLOB NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS auth_session (
    token_hash TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS credential (
    id TEXT PRIMARY KEY,
    owner_kind TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    field TEXT NOT NULL,
    key_version INTEGER NOT NULL DEFAULT 1,
    nonce BLOB NOT NULL,
    ciphertext BLOB NOT NULL,
    tag BLOB NOT NULL,
    mask TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(owner_kind, owner_id, field)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS account_status (
    id INTEGER PRIMARY KEY,
    expires INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS renewal (
    id INTEGER PRIMARY KEY,
    next_try INTEGER NOT NULL,
    ticket TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS job (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    dedupe_key TEXT,
    payload TEXT NOT NULL,
    status TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    due_at INTEGER NOT NULL,
    expires_at INTEGER,
    claimed_at INTEGER,
    error TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE UNIQUE INDEX IF NOT EXISTS idx_job_dedupe_active
    ON job(dedupe_key)
    WHERE dedupe_key IS NOT NULL AND status IN ('pending', 'running');

  CREATE INDEX IF NOT EXISTS idx_job_due
    ON job(status, due_at);

  CREATE TABLE IF NOT EXISTS una_player (
    id INTEGER PRIMARY KEY,
    body TEXT NOT NULL,
    boot TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS una_collection (
    kind TEXT NOT NULL,
    mid TEXT NOT NULL,
    body TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY(kind, mid)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS una_play_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mid TEXT NOT NULL,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    album TEXT NOT NULL DEFAULT '',
    album_name TEXT NOT NULL DEFAULT '',
    singer_mid TEXT NOT NULL DEFAULT '',
    by TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    listened INTEGER NOT NULL DEFAULT 0
  ) STRICT;

  CREATE INDEX IF NOT EXISTS idx_una_play_log_started ON una_play_log(started_at);
  CREATE INDEX IF NOT EXISTS idx_una_play_log_mid ON una_play_log(mid, id);

  CREATE TABLE IF NOT EXISTS una_note_entry (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mid TEXT NOT NULL,
    stamp REAL NOT NULL,
    pos REAL NOT NULL,
    author TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    lines TEXT NOT NULL DEFAULT '[]'
  ) STRICT;

  CREATE INDEX IF NOT EXISTS idx_una_note_mid ON una_note_entry(mid, stamp, created_at);

  CREATE TABLE IF NOT EXISTS una_ear (
    mid TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    status TEXT NOT NULL,
    signal TEXT NOT NULL DEFAULT '',
    segments TEXT NOT NULL DEFAULT '[]',
    summary TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS una_his_listen (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mid TEXT NOT NULL,
    body TEXT NOT NULL,
    requested_at INTEGER NOT NULL,
    delivered INTEGER NOT NULL DEFAULT 0
  ) STRICT;

  CREATE INDEX IF NOT EXISTS idx_una_his_listen_req ON una_his_listen(requested_at DESC);

  CREATE TABLE IF NOT EXISTS una_share (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER,
    run_id INTEGER,
    mid TEXT NOT NULL,
    song_json TEXT NOT NULL,
    pos REAL NOT NULL DEFAULT 0,
    lyrics_json TEXT NOT NULL DEFAULT '[]',
    sender TEXT NOT NULL,
    signer TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    deliver_at INTEGER,
    claimed_at INTEGER,
    status TEXT NOT NULL DEFAULT 'sent',
    note TEXT NOT NULL DEFAULT '',
    words TEXT NOT NULL DEFAULT ''
  ) STRICT;

  CREATE INDEX IF NOT EXISTS idx_una_share_status ON una_share(status, deliver_at, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_una_share_mid ON una_share(mid, status);

  CREATE TABLE IF NOT EXISTS una_song_meta (
    mid TEXT PRIMARY KEY,
    body TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS una_his_keep (
    mid TEXT PRIMARY KEY,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  `,
];

function userVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number } | undefined;
  return row?.user_version ?? 0;
}

export function migrate(db: DatabaseSync): void {
  if (userVersion(db) === MIGRATIONS.length) return;
  for (;;) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const applied = userVersion(db);
      if (applied >= MIGRATIONS.length) {
        db.exec("COMMIT");
        return;
      }
      db.exec(MIGRATIONS[applied]!);
      db.exec(`PRAGMA user_version = ${applied + 1}`);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
}

function keepStatements(db: DatabaseSync): void {
  const compile = db.prepare.bind(db);
  const kept = new Map<string, StatementSync>();
  db.prepare = (sql: string): StatementSync => {
    const hit = kept.get(sql);
    if (hit) {
      kept.delete(sql);
      kept.set(sql, hit);
      return hit;
    }
    const statement = compile(sql);
    kept.set(sql, statement);
    if (kept.size > KEPT_STATEMENTS) kept.delete(kept.keys().next().value!);
    return statement;
  };
}

export function openDatabase(path: string): DatabaseSync {
  if (path !== ":memory:") {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path, { timeout: BUSY_TIMEOUT_MS });
  if (path !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA synchronous = NORMAL");
  }
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  keepStatements(db);
  return db;
}

const GLOBAL_KEY = "__audimus_db__";
type DbGlobal = typeof globalThis & { [GLOBAL_KEY]?: DatabaseSync };

export function getDb(): DatabaseSync {
  const g = globalThis as DbGlobal;
  if (!g[GLOBAL_KEY]) {
    g[GLOBAL_KEY] = openDatabase(dbPath());
  }
  return g[GLOBAL_KEY]!;
}

export function closeDb(): void {
  const g = globalThis as DbGlobal;
  const db = g[GLOBAL_KEY];
  if (db) {
    delete g[GLOBAL_KEY];
    try {
      db.close();
    } catch {
      // Ignore already closed
    }
  }
}

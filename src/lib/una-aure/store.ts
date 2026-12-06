import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { hasLiveJob } from "../jobs.ts";
import { nowMs } from "../time.ts";
import { applyOp, emptyPlayer, type OpResult, type PlayerOp } from "./player-logic.ts";
import { fmtSec, noteSpan } from "./note-lines.ts";
import type {
  DisplayNames,
  EarRecord,
  EarSegment,
  Entry,
  HomeState,
  LiveState,
  NoteEntry,
  NoteLine,
  OursItem,
  OursTag,
  Player,
  PlayMode,
  RecentItem,
  ShareStatus,
  ShareTicket,
  Song,
  SongMarks,
  StatsData,
  StatsGroup,
  StatsItem,
  StatsRange,
} from "./types.ts";

const boot = String(process.pid) + ":" + String(Math.floor(nowMs() - process.uptime() * 1000));
let initialized = false;

export const DEFAULT_NAMES: DisplayNames = {
  userName: "我",
  aiName: "AI",
};

export function getDisplayNames(db: DatabaseSync): DisplayNames {
  const u = db.prepare("SELECT value FROM db_meta WHERE key = 'user_name'").get() as
    | { value: string }
    | undefined;
  const a = db.prepare("SELECT value FROM db_meta WHERE key = 'ai_name'").get() as
    | { value: string }
    | undefined;
  return {
    userName: u?.value?.trim() || DEFAULT_NAMES.userName,
    aiName: a?.value?.trim() || DEFAULT_NAMES.aiName,
  };
}

export function setDisplayNames(
  db: DatabaseSync,
  patch: Partial<DisplayNames>,
): DisplayNames {
  const cur = getDisplayNames(db);
  const userName =
    typeof patch.userName === "string" && patch.userName.trim()
      ? patch.userName.trim().slice(0, 24)
      : cur.userName;
  const aiName =
    typeof patch.aiName === "string" && patch.aiName.trim()
      ? patch.aiName.trim().slice(0, 24)
      : cur.aiName;
  const up = db.prepare(
    "INSERT INTO db_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  );
  up.run("user_name", userName);
  up.run("ai_name", aiName);
  return { userName, aiName };
}

export function getPublicUrl(db: DatabaseSync): string {
  const envUrl = process.env.PUBLIC_URL?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, "");
  const row = db.prepare("SELECT value FROM db_meta WHERE key = 'public_url'").get() as
    | { value: string }
    | undefined;
  return (row?.value?.trim() || "").replace(/\/+$/, "");
}

export function setPublicUrl(db: DatabaseSync, url: string): string {
  const clean = url.trim().replace(/\/+$/, "").slice(0, 300);
  db.prepare(
    "INSERT INTO db_meta (key, value) VALUES ('public_url', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  ).run(clean);
  return clean;
}

function normalizePlayer(raw: Partial<Player>): Player {
  const mode: PlayMode =
    raw.mode === "shuffle" || raw.mode === "single" || raw.mode === "order"
      ? raw.mode
      : raw.loop
        ? "single"
        : "order";
  return {
    queue: Array.isArray(raw.queue) ? raw.queue : [],
    index: Number.isInteger(raw.index) ? raw.index! : 0,
    pos: Number.isFinite(raw.pos) ? Number(raw.pos) : 0,
    play: Boolean(raw.play),
    mode,
    loop: mode === "single",
    serial: Number.isInteger(raw.serial) ? raw.serial! : 0,
    back: Array.isArray(raw.back) ? raw.back.filter((k): k is string => typeof k === "string") : [],
  };
}

export function webStart(db: DatabaseSync) {
  if (initialized) return;
  const row = db.prepare("SELECT body FROM una_player WHERE id=1").get() as
    | { body: string }
    | undefined;
  if (row) {
    const p = normalizePlayer(JSON.parse(String(row.body)));
    p.play = false;
    db.prepare("UPDATE una_player SET body=?,boot=? WHERE id=1").run(JSON.stringify(p), boot);
  }
  initialized = true;
}

export function readPlayer(db: DatabaseSync): Player {
  const row = db.prepare("SELECT body,boot FROM una_player WHERE id=1").get() as
    | { body: string }
    | undefined;
  if (!row) return emptyPlayer();
  return normalizePlayer(JSON.parse(String(row.body)));
}

export function saveSongMeta(db: DatabaseSync, s: Song, at = nowMs()) {
  db.prepare("INSERT OR REPLACE INTO una_song_meta(mid, body, updated_at) VALUES(?,?,?)").run(
    s.mid,
    JSON.stringify(s),
    at,
  );
}

/** The song as last seen from QQ (saved whenever it is played, queued or listened to). */
export function readSongMeta(db: DatabaseSync, mid: string): Song | null {
  const row = db.prepare("SELECT body FROM una_song_meta WHERE mid=?").get(mid) as
    | { body: string }
    | undefined;
  if (!row) return null;
  try {
    const s = JSON.parse(row.body) as Song;
    return s && s.mid === mid && typeof s.title === "string" ? s : null;
  } catch {
    return null;
  }
}

export function recordPlayStart(db: DatabaseSync, s: Song, by: "他" | "她", at = nowMs()) {
  saveSongMeta(db, s, at);
  db.prepare(
    `INSERT INTO una_play_log(mid, title, artist, album, album_name, singer_mid, by, started_at, updated_at, listened)
     VALUES(?,?,?,?,?,?,?,?,?,0)`,
  ).run(
    s.mid,
    s.title,
    s.artist,
    s.album || "",
    s.albumName || "",
    s.singerMid || "",
    by,
    at,
    at,
  );
}

export const RECENT_SYNC_SECONDS = 1;

export function recordPlayProgress(db: DatabaseSync, mid: string, at = nowMs()): boolean {
  const row = db
    .prepare("SELECT id, updated_at, listened FROM una_play_log WHERE mid=? ORDER BY id DESC LIMIT 1")
    .get(mid) as { id: number; updated_at: number; listened: number } | undefined;
  if (!row) return false;
  const delta = Math.round((at - row.updated_at) / 1000);
  const addSec = delta > 0 && delta <= 20 ? delta : 5;
  const nextListened = row.listened + addSec;
  db.prepare("UPDATE una_play_log SET updated_at=?, listened=? WHERE id=?").run(
    at,
    nextListened,
    row.id,
  );
  return row.listened < RECENT_SYNC_SECONDS && nextListened >= RECENT_SYNC_SECONDS;
}

export function applyPlayerOp(
  db: DatabaseSync,
  op: PlayerOp,
  rand?: () => number,
): OpResult & { syncRecent?: Song } {
  if ("entry" in op) saveSongMeta(db, op.entry.song);
  if (op.t === "replace") for (const e of op.entries) saveSongMeta(db, e.song);
  let result: OpResult | null = null;
  db.exec("BEGIN IMMEDIATE");
  try {
    result = applyOp(readPlayer(db), op, rand);
    if (!result.noop) {
      db.prepare("INSERT OR REPLACE INTO una_player(id,body,boot) VALUES(1,?,?)").run(
        JSON.stringify(result.player),
        boot,
      );
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  let syncRecent: Song | undefined;
  if (op.t === "progress" && !result.noop && result.player.play) {
    const cur = result.player.queue[result.player.index];
    if (cur && recordPlayProgress(db, cur.song.mid)) syncRecent = cur.song;
  }
  if (result.started) recordPlayStart(db, result.started.song, result.started.by);
  return syncRecent ? { ...result, syncRecent } : result;
}

export function add(db: DatabaseSync, entry: Entry, immediate: boolean) {
  return applyPlayerOp(db, { t: immediate ? "pick" : "queue", entry }).player;
}

export function insertNextUp(
  db: DatabaseSync,
  entry: Entry,
): { player: Player; picked: boolean } {
  const r = applyPlayerOp(db, { t: "next-up", entry });
  return { player: r.player, picked: r.started !== null };
}

export function removeFromQueue(db: DatabaseSync, target: { index?: number; key?: string }) {
  const p = readPlayer(db);
  const key =
    typeof target.key === "string" && target.key
      ? target.key
      : typeof target.index === "number" && Number.isInteger(target.index)
        ? p.queue[target.index]?.key
        : undefined;
  if (!key) return p;
  return applyPlayerOp(db, { t: "remove", key }).player;
}

export function clearQueue(db: DatabaseSync) {
  return applyPlayerOp(db, { t: "clear" }).player;
}

export function reorderQueue(db: DatabaseSync, from: number, to: number) {
  return applyPlayerOp(db, { t: "reorder", from, to }).player;
}

export function jumpQueue(db: DatabaseSync, index: number) {
  const key = readPlayer(db).queue[index]?.key;
  return key ? applyPlayerOp(db, { t: "jump", key }).player : readPlayer(db);
}

export function patchEntry(db: DatabaseSync, key: string, fn: (e: Entry) => Entry) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const p = readPlayer(db);
    const at = p.queue.findIndex((e) => e.key === key);
    if (at >= 0) {
      p.queue[at] = fn(p.queue[at]!);
      db.prepare("INSERT OR REPLACE INTO una_player(id,body,boot) VALUES(1,?,?)").run(
        JSON.stringify(p),
        boot,
      );
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  const entry = readPlayer(db).queue.find((e) => e.key === key);
  if (entry) saveSongMeta(db, entry.song);
}

export function control(
  db: DatabaseSync,
  action: string,
  key?: string,
  position?: number,
  nextMode?: PlayMode,
  to?: number,
) {
  const pos = Number.isFinite(position) ? Number(position) : undefined;
  let op: PlayerOp | null = null;
  if (action === "progress" && pos !== undefined) op = { t: "progress", key, pos };
  else if (action === "seek" && pos !== undefined) op = { t: "seek", key, pos };
  else if (action === "pause") op = { t: "pause", key, ...(pos !== undefined ? { pos } : {}) };
  else if (action === "play") op = { t: "play", key, ...(pos !== undefined ? { pos } : {}) };
  else if (action === "prev" || action === "next" || action === "ended") {
    op = { t: "step", dir: action, key, ...(to !== undefined ? { to } : {}) };
  } else if (action === "mode" && nextMode) op = { t: "mode", mode: nextMode };
  else if (action === "loop") {
    op = { t: "mode", mode: readPlayer(db).mode === "single" ? "order" : "single" };
  }
  if (!op) return readPlayer(db);
  return applyPlayerOp(db, op).player;
}

export function collect(db: DatabaseSync, s: Song, kind: "ours" | "his") {
  saveSongMeta(db, s);
  db.prepare("INSERT OR IGNORE INTO una_collection(kind,mid,body,at) VALUES(?,?,?,?)").run(
    kind,
    s.mid,
    JSON.stringify(s),
    nowMs(),
  );
}

export function addNote(
  db: DatabaseSync,
  song: Song,
  stamp: number,
  pos: number,
  author: "她" | "他",
  body: string,
  at = nowMs(),
  lines: NoteLine[] = [],
): NoteEntry {
  saveSongMeta(db, song, at);
  const cleaned = cleanNoteLines(lines);
  const res = db
    .prepare(
      "INSERT INTO una_note_entry(mid, stamp, pos, author, body, created_at, lines) VALUES(?,?,?,?,?,?,?)",
    )
    .run(song.mid, stamp, pos, author, body, at, JSON.stringify(cleaned));
  return {
    id: Number(res.lastInsertRowid),
    mid: song.mid,
    stamp,
    ...(cleaned.length > 0 ? { lines: cleaned } : {}),
    pos,
    author,
    body,
    createdAt: at,
  };
}

export function cleanNoteLines(raw: unknown): NoteLine[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: NoteLine[] = [];
  for (const x of raw.slice(0, 200)) {
    const v = x as { i?: unknown; at?: unknown; text?: unknown } | null;
    const i = Number(v?.i);
    const at = Number(v?.at);
    if (
      !Number.isInteger(i) ||
      i < 0 ||
      !Number.isFinite(at) ||
      at < 0 ||
      typeof v?.text !== "string" ||
      seen.has(i)
    ) {
      continue;
    }
    seen.add(i);
    out.push({ i, at, text: v.text.slice(0, 500) });
  }
  return out.sort((a, b) => a.i - b.i);
}

function parseNoteLines(raw: string | null | undefined): NoteLine[] {
  if (!raw || raw === "[]") return [];
  try {
    return cleanNoteLines(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function listNotes(db: DatabaseSync, mid: string): NoteEntry[] {
  if (!mid) return [];
  const rows = db
    .prepare(
      "SELECT id, mid, stamp, pos, author, body, created_at, lines FROM una_note_entry WHERE mid=? ORDER BY stamp ASC, created_at ASC, id ASC",
    )
    .all(mid) as {
    id: number;
    mid: string;
    stamp: number;
    pos: number;
    author: "她" | "他";
    body: string;
    created_at: number;
    lines: string;
  }[];
  return rows.map((r) => {
    const lines = parseNoteLines(r.lines);
    return {
      id: r.id,
      mid: r.mid,
      stamp: r.stamp,
      ...(lines.length > 0 ? { lines } : {}),
      pos: r.pos,
      author: r.author,
      body: r.body,
      createdAt: r.created_at,
    };
  });
}

export function songMarks(db: DatabaseSync, mids: readonly string[]): Record<string, SongMarks> {
  const out: Record<string, SongMarks> = {};
  const count = db.prepare("SELECT COUNT(*) AS n FROM una_share WHERE mid = ? AND status = 'sent'");
  for (const mid of new Set(mids)) {
    if (!/^[A-Za-z0-9]{4,32}$/.test(mid)) continue;
    out[mid] = { notes: listNotes(db, mid), shares: (count.get(mid) as { n: number }).n };
  }
  return out;
}

export function recordHisListen(
  db: DatabaseSync,
  song: Song,
  delivered: boolean,
  at = nowMs(),
): number {
  saveSongMeta(db, song, at);
  const res = db
    .prepare("INSERT INTO una_his_listen(mid, body, requested_at, delivered) VALUES(?,?,?,?)")
    .run(song.mid, JSON.stringify(song), at, delivered ? 1 : 0);
  return Number(res.lastInsertRowid);
}

export function listHisListened(db: DatabaseSync, limit = 100): Song[] {
  const rows = db
    .prepare(
      "SELECT mid, body, MAX(requested_at) AS last_at FROM una_his_listen GROUP BY mid ORDER BY last_at DESC LIMIT ?",
    )
    .all(limit) as { mid: string; body: string }[];
  return rows.map((r) => JSON.parse(r.body) as Song);
}

export function listHisHeard(
  db: DatabaseSync,
  limit = 30,
): { song: Song; at: number; summary?: string }[] {
  const rows = db
    .prepare(
      `SELECT l.body, MAX(l.requested_at) AS last_at, e.summary, e.status
       FROM una_his_listen l LEFT JOIN una_ear e ON e.mid = l.mid
       GROUP BY l.mid ORDER BY last_at DESC LIMIT ?`,
    )
    .all(limit) as {
    body: string;
    last_at: number;
    summary: string | null;
    status: string | null;
  }[];
  return rows.map((r) => ({
    song: JSON.parse(r.body) as Song,
    at: Number(r.last_at),
    ...(r.status === "done" && r.summary ? { summary: r.summary } : {}),
  }));
}

export function markHisListenDelivered(db: DatabaseSync, id: number) {
  db.prepare("UPDATE una_his_listen SET delivered = 1 WHERE id = ?").run(id);
}

const SHARE_COLS =
  "id, message_id, song_json, pos, lyrics_json, sender, signer, created_at, deliver_at, status, note";

type ShareRow = {
  id: number;
  message_id: number | null;
  song_json: string;
  pos: number;
  lyrics_json: string;
  sender: "her" | "him";
  signer: string;
  created_at: number;
  deliver_at: number | null;
  status: ShareStatus;
  note: string;
};

function ticketOf(r: ShareRow): ShareTicket {
  return {
    id: r.id,
    messageId: r.message_id,
    song: JSON.parse(r.song_json) as Song,
    pos: r.pos,
    lyrics: JSON.parse(r.lyrics_json) as { text: string; trans?: string }[],
    sender: r.sender,
    signer: r.signer,
    createdAt: r.created_at,
    ...(r.deliver_at !== null ? { deliverAt: r.deliver_at } : {}),
    ...(r.status !== "sent" ? { status: r.status } : {}),
    ...(r.note ? { note: r.note } : {}),
  };
}

const LYRIC_MAX = 500;

export function cleanShareLyrics(raw: unknown): { text: string; trans?: string }[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((x): x is { text: string; trans?: unknown } =>
      Boolean(x && typeof (x as { text?: unknown }).text === "string"),
    )
    .map((x) => ({
      text: x.text.slice(0, LYRIC_MAX),
      ...(typeof x.trans === "string" && x.trans ? { trans: x.trans.slice(0, LYRIC_MAX) } : {}),
    }))
    .filter((x) => x.text.trim() !== "")
    .slice(0, 400);
}

export function saveShare(
  db: DatabaseSync,
  input: {
    messageId?: number | null;
    runId?: number | null;
    song: Song;
    pos: number;
    lyrics: { text: string; trans?: string }[];
    sender: "her" | "him";
    signer: string;
    at?: number;
    deliverAt?: number;
    note?: string;
    words?: string;
  },
): ShareTicket {
  const at = input.at ?? nowMs();
  saveSongMeta(db, input.song, at);
  const scheduled = input.deliverAt !== undefined;
  const res = db
    .prepare(
      `INSERT INTO una_share(message_id, run_id, mid, song_json, pos, lyrics_json, sender, signer, created_at, deliver_at, status, note, words)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      input.messageId ?? null,
      input.runId ?? null,
      input.song.mid,
      JSON.stringify(input.song),
      input.pos,
      JSON.stringify(input.lyrics),
      input.sender,
      input.signer.trim().slice(0, 20),
      at,
      scheduled ? input.deliverAt! : null,
      scheduled ? "pending" : "sent",
      (input.note ?? "").slice(0, 2000),
      (input.words ?? "").slice(0, 20_000),
    );
  return ticketOf(
    db
      .prepare(`SELECT ${SHARE_COLS} FROM una_share WHERE id = ?`)
      .get(Number(res.lastInsertRowid)) as ShareRow,
  );
}

export function listSealed(db: DatabaseSync): ShareTicket[] {
  return (
    db
      .prepare(
        `SELECT ${SHARE_COLS} FROM una_share WHERE status IN ('pending', 'failed') ORDER BY deliver_at ASC, id ASC`,
      )
      .all() as ShareRow[]
  ).map(ticketOf);
}

/**
 * Shares displayed on the Player's Shares page (`op=sealed`):
 * Pending/failed scheduled shares at the top (ordered by `deliver_at ASC`),
 * followed by all sent shares from both user and AI (ordered newest first).
 */
export function listPlayerShares(db: DatabaseSync): ShareTicket[] {
  return (
    db
      .prepare(
        `SELECT ${SHARE_COLS} FROM una_share
         ORDER BY CASE WHEN status = 'sent' THEN 1 ELSE 0 END,
                  CASE WHEN status = 'sent' THEN -created_at ELSE deliver_at END,
                  id DESC`,
      )
      .all() as ShareRow[]
  ).map(ticketOf);
}

export function listHerShares(db: DatabaseSync): ShareTicket[] {
  return (
    db
      .prepare(
        `SELECT ${SHARE_COLS} FROM una_share WHERE sender = 'her'
         ORDER BY CASE WHEN status = 'sent' THEN 1 ELSE 0 END,
                  CASE WHEN status = 'sent' THEN -created_at ELSE deliver_at END,
                  id DESC`,
      )
      .all() as ShareRow[]
  ).map(ticketOf);
}

/**
 * Delivered shares visible to AI (`status = 'sent'`, never `pending` or `failed` scheduled shares).
 */
export function listSharesForHim(db: DatabaseSync, limit = 50): ShareTicket[] {
  return (
    db
      .prepare(
        `SELECT ${SHARE_COLS} FROM una_share
         WHERE status = 'sent'
         ORDER BY created_at DESC, id DESC LIMIT ?`,
      )
      .all(limit) as ShareRow[]
  ).map(ticketOf);
}

/**
 * Mailbox items for AI's `check_mailbox` tool (pure read-only):
 * returns delivered song shares (with full note & lyrics excerpt) and user's lyric notes.
 */
export function readMailbox(db: DatabaseSync, limit = 25) {
  const names = getDisplayNames(db);
  const shareRows = db
    .prepare(
      `SELECT id, song_json, pos, lyrics_json, sender, created_at, note, words
         FROM una_share
        WHERE status = 'sent'
        ORDER BY created_at DESC, id DESC
        LIMIT ?`,
    )
    .all(limit) as {
    id: number;
    song_json: string;
    pos: number;
    lyrics_json: string;
    sender: "her" | "him";
    created_at: number;
    note: string;
    words: string;
  }[];

  const noteRows = db
    .prepare(
      `SELECT n.id, n.mid, n.stamp, n.pos, n.author, n.body, n.created_at, n.lines, m.body AS song_json
         FROM una_note_entry n
         LEFT JOIN una_song_meta m ON m.mid = n.mid
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT ?`,
    )
    .all(limit) as {
    id: number;
    mid: string;
    stamp: number;
    pos: number;
    author: "她" | "他";
    body: string;
    created_at: number;
    lines: string;
    song_json: string | null;
  }[];

  const shares = shareRows.map((r) => {
    const s = JSON.parse(r.song_json) as Song;
    const picked = JSON.parse(r.lyrics_json) as { text: string; trans?: string }[];
    return {
      id: r.id,
      by: r.sender === "her" ? names.userName : names.aiName,
      at: r.created_at,
      song: { mid: s.mid, title: s.title, artist: s.artist },
      ...(r.pos > 0 ? { from: fmtSec(r.pos) } : {}),
      ...(picked.length > 0 ? { lines: picked.map((l) => l.text) } : {}),
      ...(r.note ? { note: r.note } : {}),
      ...(picked.length === 0 && r.words ? { lyricsText: r.words.slice(0, 1200) } : {}),
    };
  });

  const notes = noteRows.map((r) => {
    const meta = r.song_json ? (JSON.parse(r.song_json) as Song) : null;
    const lines = parseNoteLines(r.lines);
    return {
      id: r.id,
      by: r.author === "她" ? names.userName : names.aiName,
      at: r.created_at,
      song: {
        mid: r.mid,
        title: meta?.title || r.mid,
        artist: meta?.artist || "",
      },
      quote: lines.length > 0 ? noteSpan(lines) : fmtSec(r.pos > 0 ? r.pos : r.stamp),
      text: r.body,
    };
  });

  return { shares, notes };
}

export function countPlayerShares(db: DatabaseSync): number {
  return Number(
    (db.prepare("SELECT COUNT(*) AS n FROM una_share").get() as { n: number }).n,
  );
}

export function countSealed(db: DatabaseSync): number {
  return Number(
    (
      db
        .prepare("SELECT COUNT(*) AS n FROM una_share WHERE status IN ('pending', 'failed')")
        .get() as { n: number }
    ).n,
  );
}

export type SealedEdit =
  | { ok: true; ticket: ShareTicket }
  | { ok: false; status: ShareStatus | "gone" };

function shareStatus(db: DatabaseSync, id: number): ShareStatus | "gone" {
  const row = db.prepare("SELECT status FROM una_share WHERE id = ?").get(id) as
    | { status: ShareStatus }
    | undefined;
  return row?.status ?? "gone";
}

export function editSealed(
  db: DatabaseSync,
  id: number,
  patch: { deliverAt: number; signer: string; note: string },
): SealedEdit {
  const res = db
    .prepare(
      `UPDATE una_share SET deliver_at = ?, signer = ?, note = ?, status = 'pending', claimed_at = NULL
       WHERE id = ? AND status IN ('pending', 'failed')`,
    )
    .run(patch.deliverAt, patch.signer.trim().slice(0, 20), patch.note.slice(0, 2000), id);
  if (Number(res.changes) !== 1) return { ok: false, status: shareStatus(db, id) };
  return {
    ok: true,
    ticket: ticketOf(db.prepare(`SELECT ${SHARE_COLS} FROM una_share WHERE id = ?`).get(id) as ShareRow),
  };
}

export function deleteSealed(
  db: DatabaseSync,
  id: number,
): { ok: true } | { ok: false; status: ShareStatus | "gone" } {
  const res = db
    .prepare("DELETE FROM una_share WHERE id = ? AND status IN ('pending', 'failed')")
    .run(id);
  if (Number(res.changes) !== 1) return { ok: false, status: shareStatus(db, id) };
  return { ok: true };
}

export const SHARE_CLAIM_STALE = 10 * 60 * 1000;

export function claimSealed(db: DatabaseSync, id: number, now = nowMs()): ShareTicket | null {
  const stale = db
    .prepare("SELECT status, claimed_at FROM una_share WHERE id = ?")
    .get(id) as { status: ShareStatus; claimed_at: number | null } | undefined;
  if (stale?.status === "sending") {
    if (stale.claimed_at !== null && now - stale.claimed_at > SHARE_CLAIM_STALE) {
      db.prepare(
        "UPDATE una_share SET status = 'pending', claimed_at = NULL WHERE id = ? AND status = 'sending'",
      ).run(id);
    }
  }
  const res = db
    .prepare(
      "UPDATE una_share SET status = 'sending', claimed_at = ? WHERE id = ? AND status = 'pending' AND deliver_at <= ?",
    )
    .run(now, id, now);
  if (Number(res.changes) !== 1) return null;
  return ticketOf(db.prepare(`SELECT ${SHARE_COLS} FROM una_share WHERE id = ?`).get(id) as ShareRow);
}

export function markSealedDelivered(db: DatabaseSync, id: number, at: number) {
  db.prepare(
    "UPDATE una_share SET status = 'sent', claimed_at = NULL, created_at = ? WHERE id = ?",
  ).run(at, id);
}

export function markSealedFailed(db: DatabaseSync, id: number) {
  db.prepare("UPDATE una_share SET status = 'failed', claimed_at = NULL WHERE id = ? AND status = 'sending'").run(
    id,
  );
}

export function releaseSealed(db: DatabaseSync, id: number) {
  db.prepare("UPDATE una_share SET status = 'pending', claimed_at = NULL WHERE id = ? AND status = 'sending'").run(
    id,
  );
}

export function readEar(db: DatabaseSync, mid: string): EarRecord | null {
  if (!mid) return null;
  const row = db
    .prepare(
      "SELECT mid, title, artist, status, signal, segments, summary, model, error, updated_at FROM una_ear WHERE mid=?",
    )
    .get(mid) as
    | {
        mid: string;
        title: string;
        artist: string;
        status: EarRecord["status"];
        signal: string;
        segments: string;
        summary: string;
        model: string;
        error: string;
        updated_at: number;
      }
    | undefined;
  if (!row) return null;
  let segments: EarSegment[] = [];
  try {
    segments = JSON.parse(row.segments) as EarSegment[];
  } catch {
    segments = [];
  }
  segments = fitEarTimeline(segments, earDuration(db, row.mid, row.signal));
  // A pending / running record whose job expired, went stale or gave up would otherwise read as
  // "listening" forever; report it as failed (listening again re-queues it).
  const orphaned =
    (row.status === "pending" || row.status === "running") && !hasLiveJob(db, `una_ear:${row.mid}`);
  return {
    mid: row.mid,
    title: row.title,
    artist: row.artist,
    status: orphaned ? "failed" : row.status,
    signal: row.signal,
    segments,
    summary: row.summary,
    model: row.model,
    error: orphaned ? row.error || "expired" : row.error,
    updatedAt: row.updated_at,
  };
}

function earDuration(db: DatabaseSync, mid: string, signal: string): number {
  try {
    const d = Number((JSON.parse(signal || "{}") as { duration?: unknown }).duration);
    if (d > 0) return d;
  } catch {
    // Fall back to song metadata
  }
  const meta = db.prepare("SELECT body FROM una_song_meta WHERE mid=?").get(mid) as
    | { body: string }
    | undefined;
  try {
    const d = Number((JSON.parse(meta?.body || "{}") as { seconds?: unknown }).seconds);
    return d > 0 ? d : 0;
  } catch {
    return 0;
  }
}

export function fitEarTimeline(segments: EarSegment[], duration: number): EarSegment[] {
  if (!(duration > 0) || segments.length === 0) return segments;
  const last = Math.max(...segments.map((seg) => seg.end));
  if (last <= duration) return segments;
  const k = last > duration + 5 ? duration / last : 1;
  return segments
    .map((seg) => ({
      ...seg,
      start: Math.round(seg.start * k),
      end: Math.min(Math.round(duration), Math.round(seg.end * k)),
    }))
    .filter((seg) => seg.end > seg.start);
}

export function earLineAt(ear: EarRecord | null, pos: number): string {
  if (!ear || ear.status !== "done") return "";
  const hit = ear.segments.find((seg) => pos >= seg.start && pos <= seg.end);
  if (hit?.text) return hit.text;
  if (ear.segments.length > 0) {
    const prev = [...ear.segments].reverse().find((seg) => seg.start <= pos);
    if (prev?.text) return prev.text;
    return ear.segments[0]?.text || "";
  }
  return ear.summary || "";
}

export function earBasis(ear: EarRecord | null): string {
  if (!ear?.signal) return "";
  let signal: { key?: unknown; bpm?: unknown; onsetDensity?: unknown; energyCurve?: unknown };
  try {
    signal = JSON.parse(ear.signal) as typeof signal;
  } catch {
    return "";
  }
  if (!signal || typeof signal !== "object") return "";
  const key =
    typeof signal.key === "string" && signal.key !== "未知" ? signal.key.replace(/\s+/g, "") : "";
  const bpm = Number(signal.bpm) > 0 ? `${Math.round(Number(signal.bpm))}BPM` : "";
  const curve = Array.isArray(signal.energyCurve)
    ? signal.energyCurve.filter((n): n is number => typeof n === "number" && Number.isFinite(n))
    : [];
  const density = Number(signal.onsetDensity);
  let feel = "";
  if (curve.length > 0 && Number.isFinite(density)) {
    const avg = curve.reduce((sum, n) => sum + n, 0) / curve.length;
    feel = avg < 0.55 ? "安静" : avg >= 0.72 ? "饱满" : density >= 2.6 ? "明快" : "舒缓";
  }
  return [key, bpm, feel].filter(Boolean).join(" ");
}

export function listRecent(db: DatabaseSync, limit = 100): RecentItem[] {
  const rows = db
    .prepare(
      `SELECT mid, title, artist, album, album_name, singer_mid, by, MAX(started_at) AS last_at, SUM(listened) AS total_sec
       FROM una_play_log
       GROUP BY mid
       ORDER BY last_at DESC
       LIMIT ?`,
    )
    .all(limit) as {
    mid: string;
    title: string;
    artist: string;
    album: string;
    album_name: string;
    singer_mid: string;
    by: "她" | "他";
    last_at: number;
    total_sec: number;
  }[];
  return rows.map((r) => ({
    song: {
      mid: r.mid,
      id: 0,
      title: r.title,
      artist: r.artist,
      album: r.album,
      ...(r.album_name ? { albumName: r.album_name } : {}),
      ...(r.singer_mid ? { singerMid: r.singer_mid } : {}),
      seconds: 0,
    },
    by: r.by,
    at: r.last_at,
    listened: r.total_sec,
  }));
}

export function mergeRecent(
  local: readonly RecentItem[],
  qq: readonly { song: Song; at: number }[],
  limit = 100,
): RecentItem[] {
  const map = new Map<string, RecentItem>();
  for (const item of local) {
    const cur = map.get(item.song.mid);
    if (!cur || item.at > cur.at) map.set(item.song.mid, item);
  }
  for (const item of qq) {
    const cur = map.get(item.song.mid);
    if (!cur) {
      map.set(item.song.mid, { song: item.song, by: "她", at: item.at, listened: 0 });
    } else if (item.at > cur.at) {
      map.set(item.song.mid, {
        ...cur,
        song: cur.song.album ? cur.song : item.song,
        at: item.at,
      });
    }
  }
  return [...map.values()].sort((a, b) => b.at - a.at).slice(0, limit);
}

export function listOurs(db: DatabaseSync): OursItem[] {
  const names = getDisplayNames(db);
  const myNoteTag = `${names.userName}的留言`;
  const aiNoteTag = `${names.aiName}的留言`;
  const aiPickTag = `${names.aiName}点的`;
  const myShareTag = `${names.userName}的分享`;
  const aiShareTag = `${names.aiName}的分享`;

  const map = new Map<string, { song: Song | null; tags: Map<OursTag, number>; at: number }>();
  const touch = (
    mid: string,
    tag: OursTag | null,
    firstAt: number,
    lastAt: number,
    s?: Song,
  ) => {
    let entry = map.get(mid);
    if (!entry) {
      entry = { song: s ?? null, tags: new Map(), at: lastAt };
      map.set(mid, entry);
    }
    if (s && !entry.song) entry.song = s;
    if (tag) {
      const prev = entry.tags.get(tag);
      if (prev === undefined || firstAt < prev) entry.tags.set(tag, firstAt);
    }
    if (lastAt > entry.at) entry.at = lastAt;
  };

  const noteRows = db
    .prepare(
      "SELECT mid, author, MIN(created_at) AS first_at, MAX(created_at) AS last_at FROM una_note_entry GROUP BY mid, author",
    )
    .all() as { mid: string; author: string; first_at: number; last_at: number }[];
  for (const r of noteRows) {
    touch(r.mid, r.author === "他" ? aiNoteTag : myNoteTag, r.first_at, r.last_at);
  }

  const hisPickRows = db
    .prepare(
      `SELECT mid, title, artist, album, album_name, singer_mid, MIN(started_at) AS first_at, MAX(started_at) AS last_at
       FROM una_play_log WHERE by = '他' GROUP BY mid`,
    )
    .all() as {
    mid: string;
    title: string;
    artist: string;
    album: string;
    album_name: string;
    singer_mid: string;
    first_at: number;
    last_at: number;
  }[];
  for (const r of hisPickRows) {
    touch(r.mid, aiPickTag, r.first_at, r.last_at, {
      mid: r.mid,
      id: 0,
      title: r.title,
      artist: r.artist,
      album: r.album,
      ...(r.album_name ? { albumName: r.album_name } : {}),
      ...(r.singer_mid ? { singerMid: r.singer_mid } : {}),
      seconds: 0,
    });
  }

  const player = readPlayer(db);
  for (const q of player.queue) {
    if (q.by === "他") {
      const existing = map.get(q.song.mid);
      const at = q.at ?? nowMs();
      if (!existing?.tags.has(aiPickTag)) touch(q.song.mid, aiPickTag, at, at, q.song);
    }
  }

  const shareRows = db
    .prepare(
      `SELECT mid, sender, song_json, MIN(created_at) AS first_at, MAX(created_at) AS last_at
         FROM una_share
        WHERE status = 'sent'
        GROUP BY mid, sender`,
    )
    .all() as {
    mid: string;
    sender: string;
    song_json: string;
    first_at: number;
    last_at: number;
  }[];
  for (const r of shareRows) {
    touch(
      r.mid,
      r.sender === "him" ? aiShareTag : myShareTag,
      r.first_at,
      r.last_at,
      JSON.parse(r.song_json) as Song,
    );
  }

  const oldOurs = db
    .prepare("SELECT mid, body, at FROM una_collection WHERE kind = 'ours'")
    .all() as { mid: string; body: string; at: number }[];
  for (const r of oldOurs) touch(r.mid, null, r.at, r.at, JSON.parse(r.body) as Song);

  const metas = new Map<string, Song>();
  for (const r of db.prepare("SELECT mid, body FROM una_song_meta").all() as {
    mid: string;
    body: string;
  }[]) {
    metas.set(r.mid, JSON.parse(r.body) as Song);
  }

  const out: OursItem[] = [];
  for (const [mid, item] of map) {
    const s = item.song ?? metas.get(mid) ?? findSong(db, mid, "");
    if (!s) continue;
    const tags = [...item.tags.entries()].sort((a, b) => a[1] - b[1]).map(([tag]) => tag);
    out.push({ song: s, tags, at: item.at });
  }
  return out.sort((a, b) => b.at - a.at);
}

export function listeningStats(
  db: DatabaseSync,
  range: StatsRange,
  group: StatsGroup,
  now = nowMs(),
): StatsData {
  const days = range === "week" ? 7 : range === "month" ? 30 : 365;
  const since = now - days * 24 * 3600 * 1000;
  const rows = db
    .prepare(
      `SELECT mid, title, artist, album, album_name, singer_mid, listened
       FROM una_play_log WHERE started_at >= ?`,
    )
    .all(since) as {
    mid: string;
    title: string;
    artist: string;
    album: string;
    album_name: string;
    singer_mid: string;
    listened: number;
  }[];

  let totalSec = 0;
  const distinctSongs = new Set<string>();
  const buckets = new Map<string, StatsItem>();

  for (const r of rows) {
    totalSec += r.listened;
    distinctSongs.add(r.mid);
    const key =
      group === "artist"
        ? r.artist || "未知歌手"
        : group === "album"
          ? r.album || r.album_name || r.mid
          : r.mid;
    const name =
      group === "artist"
        ? r.artist || "未知歌手"
        : group === "album"
          ? r.album_name || r.title
          : r.title;
    const sub = group === "artist" ? undefined : r.artist;
    const cover = group === "artist" && r.singer_mid ? r.singer_mid : r.album;
    const coverType: "album" | "singer" =
      group === "artist" && r.singer_mid ? "singer" : "album";
    const cur = buckets.get(key);
    if (cur) {
      cur.count += 1;
      cur.seconds += r.listened;
      if (group === "artist" && !cur.singerMid && r.singer_mid) cur.singerMid = r.singer_mid;
    } else {
      const item: StatsItem = {
        key,
        name,
        ...(sub !== undefined ? { sub } : {}),
        cover,
        coverType,
        count: 1,
        seconds: r.listened,
      };
      if (group === "artist" && r.singer_mid) item.singerMid = r.singer_mid;
      if (group === "album" && r.album) {
        item.album = { mid: r.album, name: r.album_name || r.title, artist: r.artist };
      }
      if (group === "song") {
        item.song = {
          mid: r.mid,
          id: 0,
          title: r.title,
          artist: r.artist,
          album: r.album,
          ...(r.album_name ? { albumName: r.album_name } : {}),
          ...(r.singer_mid ? { singerMid: r.singer_mid } : {}),
          seconds: 0,
        };
      }
      buckets.set(key, item);
    }
  }

  const items = [...buckets.values()]
    .sort((a, b) => b.count - a.count || b.seconds - a.seconds)
    .slice(0, 30);
  if (group === "song") {
    const meta = db.prepare("SELECT body FROM una_song_meta WHERE mid=?");
    for (const item of items) {
      const row = item.song
        ? (meta.get(item.song.mid) as { body: string } | undefined)
        : undefined;
      if (!row) continue;
      try {
        const full = JSON.parse(row.body) as Song;
        if (full?.mid === item.song!.mid) item.song = full;
      } catch {
        // Keep play_log fallback
      }
    }
  }
  return { hours: Math.round((totalSec / 3600) * 10) / 10, songs: distinctSongs.size, items };
}

export function keepHisSong(db: DatabaseSync, s: Song, at = nowMs()) {
  saveSongMeta(db, s, at);
  db.prepare("INSERT OR REPLACE INTO una_his_keep(mid, body, created_at) VALUES(?,?,?)").run(
    s.mid,
    JSON.stringify(s),
    at,
  );
}

export function unkeepHisSong(db: DatabaseSync, mid: string): boolean {
  const res = db.prepare("DELETE FROM una_his_keep WHERE mid = ?").run(mid);
  return Number(res.changes || 0) > 0;
}

export function listHisKeep(db: DatabaseSync, limit = 200): Song[] {
  const rows = db
    .prepare("SELECT body FROM una_his_keep ORDER BY created_at DESC LIMIT ?")
    .all(limit) as { body: string }[];
  return rows.map((r) => JSON.parse(r.body) as Song);
}

export function live(db: DatabaseSync, expires: number, together = false): LiveState {
  const names = getDisplayNames(db);
  const player = readPlayer(db);
  const keep = new Set([player.index, (player.index + 1) % Math.max(1, player.queue.length)]);
  const slim: Player = {
    ...player,
    queue: player.queue.map((e, i) => (keep.has(i) ? e : { ...e, lyrics: [] })),
  };
  const current = player.queue[player.index];
  const mid = current?.song.mid || "";
  const earRec = mid ? readEar(db, mid) : null;
  const lastHis = db
    .prepare("SELECT mid, body, requested_at FROM una_his_listen ORDER BY requested_at DESC LIMIT 1")
    .get() as { mid: string; body: string; requested_at: number } | undefined;
  let hisListening: { mid: string; title: string; artist: string } | null = null;
  if (lastHis) {
    const s = JSON.parse(lastHis.body) as Song;
    const hisEar = readEar(db, lastHis.mid);
    const activeAnalysis = hisEar?.status === "pending" || hisEar?.status === "running";
    const windowMs = Math.max((s.seconds || 240) * 1000, 15 * 60 * 1000);
    if (activeAnalysis || nowMs() - lastHis.requested_at <= windowMs) {
      hisListening = { mid: s.mid, title: s.title, artist: s.artist };
    }
  }
  const body: Omit<LiveState, "v"> = {
    names,
    player: slim,
    notes: listNotes(db, mid),
    shares: mid
      ? (
          db
            .prepare("SELECT COUNT(*) AS n FROM una_share WHERE mid = ? AND status = 'sent'")
            .get(mid) as { n: number }
        ).n
      : 0,
    ear: earRec
      ? { status: earRec.status, segments: earRec.segments, summary: earRec.summary }
      : null,
    hisListening,
    together,
    expires,
  };
  const stable = { ...body, player: { ...slim, pos: 0 } };
  return {
    v: createHash("sha1").update(JSON.stringify(stable)).digest("base64url").slice(0, 16),
    ...body,
  };
}

export function home(db: DatabaseSync): HomeState {
  return {
    ours: listOurs(db),
    recent: listRecent(db, 100),
    hisListened: listHisListened(db, 100),
    hisKeep: listHisKeep(db, 200),
    statsHours: Math.round(listeningStats(db, "month", "song").hours),
    sealed: countPlayerShares(db),
  };
}

export function findSong(db: DatabaseSync, mid: string, title: string): Song | null {
  const queue = readPlayer(db).queue.map((entry) => entry.song).reverse();
  const metas = db
    .prepare("SELECT body FROM una_song_meta ORDER BY updated_at DESC")
    .all()
    .map((row) => JSON.parse(String((row as { body: string }).body)) as Song);
  const kept = db
    .prepare("SELECT body FROM una_collection ORDER BY at DESC")
    .all()
    .map((row) => JSON.parse(String((row as { body: string }).body)) as Song);
  const all = [...queue, ...metas, ...kept];
  return (
    (mid ? all.find((s) => s.mid === mid) : undefined) ??
    (title ? all.find((s) => s.title === title) : undefined) ??
    null
  );
}

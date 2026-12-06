import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { enqueueSongEar } from "./ear.ts";
import { emitUnaEvent } from "./events.ts";
import { detail, lyrics, reportRecentPlayQQ, song } from "./qq.ts";
import { nowMs } from "../time.ts";
import { addNote, applyPlayerOp, cleanNoteLines, collect, patchEntry, readPlayer } from "./store.ts";
import type { PlayerOp } from "./player-logic.ts";
import type { Entry, Line, PlayMode, Song } from "./types.ts";

function keyOf(value: unknown): string {
  return typeof value === "string" && /^[A-Za-z0-9-]{8,64}$/.test(value) ? value : randomUUID();
}

const MID = /^[A-Za-z0-9]{4,32}$/;

export function clientSong(value: unknown): Song | null {
  const v = value as Partial<Song> | null;
  if (!v || typeof v !== "object" || typeof v.mid !== "string" || !MID.test(v.mid)) return null;
  const str = (x: unknown, max = 200) => (typeof x === "string" ? x.slice(0, max) : "");
  return {
    mid: v.mid,
    id: Number.isSafeInteger(v.id) ? Number(v.id) : 0,
    title: str(v.title) || v.mid,
    artist: str(v.artist),
    album: typeof v.album === "string" && (v.album === "" || MID.test(v.album)) ? v.album : "",
    ...(str(v.albumName) ? { albumName: str(v.albumName) } : {}),
    ...(typeof v.singerMid === "string" && MID.test(v.singerMid) ? { singerMid: v.singerMid } : {}),
    seconds: Number.isFinite(v.seconds) && Number(v.seconds) > 0 ? Number(v.seconds) : 0,
    ...(Number.isFinite(v.chorus) && Number(v.chorus) > 0 ? { chorus: Number(v.chorus) } : {}),
  };
}

async function fetchFull(mid: string, idHint = 0): Promise<{ song: Song; lines: Line[] }> {
  const [track, lines] = await Promise.all([
    detail(mid),
    lyrics(mid, idHint > 0 ? idHint : undefined).catch(() => [] as Line[]),
  ]);
  return { song: song(track), lines };
}

export async function fillAround(db: DatabaseSync): Promise<void> {
  const p = readPlayer(db);
  const cur = p.queue[p.index];
  const next = p.queue[(p.index + 1) % Math.max(1, p.queue.length)];
  if (next && next.key !== cur?.key && next.ready === false) void fillEntry(db, next).catch(() => {});
  if (cur && cur.ready === false) await fillEntry(db, cur).catch(() => {});
}

const filling = new Map<string, Promise<void>>();

function fillEntry(db: DatabaseSync, entry: Entry): Promise<void> {
  const running = filling.get(entry.key);
  if (running) return running;
  const job = (async () => {
    const full = await fetchFull(entry.song.mid, entry.song.id);
    patchEntry(db, entry.key, (e) => ({
      ...e,
      song: { ...full.song },
      lyrics: full.lines.length ? full.lines : e.lyrics,
      ready: undefined,
    }));
    emitUnaEvent("live");
  })().finally(() => filling.delete(entry.key));
  filling.set(entry.key, job);
  return job;
}

function fmtPos(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export type ActResult = { title: string; dup: boolean; text?: string };

export async function act(
  db: DatabaseSync,
  action: string,
  data: Record<string, unknown>,
  by: "他" | "她",
): Promise<ActResult> {
  const run = (op: PlayerOp) => {
    const r = applyPlayerOp(db, op);
    if (r.started && by === "她" && r.player.play) enqueueSongEar(db, r.started.song, "play");
    if (r.syncRecent) {
      void reportRecentPlayQQ(r.syncRecent).catch((err) => {
        console.warn("[audimus] QQ 最近播放同步失败", {
          reason: err instanceof Error ? err.message : "unknown",
        });
      });
    }
    if (!r.noop && op.t !== "progress") {
      emitUnaEvent(by === "他" ? "all" : "live");
    }
    return r;
  };
  const nowTitle = () => {
    const p = readPlayer(db);
    return p.queue[p.index]?.song.title || "";
  };

  if (action === "pick" || action === "queue" || action === "next-up") {
    const mid = String(data.mid || "");
    if (!MID.test(mid)) throw Error("歌曲编号有误");
    const given = clientSong(data.song);
    const key = keyOf(data.key);
    let entry: Entry;
    if (action === "queue" && given && given.mid === mid) {
      entry = { key, song: given, lyrics: [], by, at: nowMs(), ready: false };
    } else {
      const full = await fetchFull(mid, given?.id ?? 0);
      entry = { key, song: full.song, lyrics: full.lines, by, at: nowMs() };
    }
    const r = run({ t: action, entry });
    await fillAround(db);
    return { title: entry.song.title, dup: r.dup };
  }

  if (action === "queue-many") {
    const songs = (Array.isArray(data.songs) ? data.songs : [])
      .map(clientSong)
      .filter((s): s is Song => s !== null)
      .slice(0, 500);
    const keys = Array.isArray(data.keys) ? data.keys : [];
    if (songs.length === 0) throw Error("列表是空的");
    run({
      t: "replace",
      entries: songs.map((s, i) => ({
        key: keyOf(keys[i]),
        song: s,
        lyrics: [],
        by,
        at: nowMs(),
        ready: false,
      })),
    });
    await fillAround(db);
    return { title: songs[0]!.title, dup: false };
  }

  if (action === "note") {
    const body = String(data.text || "").trim();
    if (!body || body.length > 1200) throw Error("请输入留言内容");
    const p = readPlayer(db);
    const cur = p.queue[p.index];
    const mid = typeof data.mid === "string" && data.mid ? data.mid : cur?.song.mid;
    if (!mid || !MID.test(mid)) throw Error("队列还是空的");
    const inQueue = p.queue.find((e) => e.song.mid === mid);
    let target: Song;
    let lines: Line[];
    if (inQueue) {
      target = inQueue.song;
      lines = inQueue.lyrics;
    } else {
      const full = await fetchFull(mid);
      target = full.song;
      lines = full.lines;
    }
    const stamp = Number(data.at);
    const isCurrent = cur?.song.mid === mid;
    const pos = Number.isFinite(Number(data.pos))
      ? Number(data.pos)
      : Number.isFinite(stamp)
        ? stamp
        : isCurrent
          ? p.pos
          : 0;
    const picked = cleanNoteLines(data.lines);
    const matched = Number.isFinite(stamp)
      ? lines.filter((x) => x.text.trim() && x.at <= stamp + 1.5).at(-1)
      : undefined;
    const finalStamp =
      picked.length > 0
        ? picked.at(-1)!.at
        : matched
          ? matched.at
          : Number.isFinite(stamp)
            ? stamp
            : isCurrent
              ? p.pos
              : 0;
    addNote(db, target, finalStamp, pos, by, body, undefined, picked);
    emitUnaEvent("all");
    return { title: target.title, dup: false, text: `留在了《${target.title}》${fmtPos(finalStamp)}那句` };
  }

  if (action === "ours") {
    const p = readPlayer(db);
    const cur = p.queue[p.index];
    if (!cur) throw Error("队列还是空的");
    collect(db, cur.song, "ours");
    emitUnaEvent("home");
    return { title: cur.song.title, dup: false };
  }

  const key = typeof data.key === "string" ? data.key : undefined;
  const pos =
    Number.isFinite(Number(data.pos)) && data.pos !== null && data.pos !== undefined
      ? Number(data.pos)
      : undefined;
  let op: PlayerOp | null = null;
  if (action === "remove") {
    const p = readPlayer(db);
    const k = key ?? (data.index !== undefined ? p.queue[Number(data.index)]?.key : undefined);
    if (!k) throw Error("队列里没有这首");
    op = { t: "remove", key: k };
  } else if (action === "clear") op = { t: "clear", all: by === "她" && data.all === true };
  else if (action === "reorder") op = { t: "reorder", from: Number(data.from), to: Number(data.to) };
  else if (action === "jump") {
    const p = readPlayer(db);
    const k = key ?? p.queue[Number(data.index)]?.key;
    if (!k) throw Error("队列里没有这首");
    op = { t: "jump", key: k };
  } else if (action === "mode") op = { t: "mode", mode: String(data.mode || "") as PlayMode };
  else if (action === "loop") {
    op = { t: "mode", mode: readPlayer(db).mode === "single" ? "order" : "single" };
  } else if (action === "progress" || action === "seek") {
    if (pos === undefined) throw Error("操作无效");
    op = { t: action, key, pos };
  } else if (action === "play" || action === "pause") {
    op = { t: action, key, ...(pos !== undefined ? { pos } : {}) };
  } else if (action === "prev" || action === "next" || action === "ended") {
    const to = Number.isInteger(data.to) ? Number(data.to) : undefined;
    op = { t: "step", dir: action, key, ...(to !== undefined ? { to } : {}) };
  }
  if (!op) throw Error("操作无效");
  if (
    op.t !== "progress" &&
    op.t !== "pause" &&
    op.t !== "play" &&
    op.t !== "seek" &&
    op.t !== "mode" &&
    op.t !== "reorder" &&
    op.t !== "clear"
  ) {
    if (!readPlayer(db).queue.length) throw Error("队列还是空的");
  }
  run(op);
  if (op.t === "step" || op.t === "jump" || op.t === "remove") await fillAround(db);
  return { title: nowTitle(), dup: false };
}

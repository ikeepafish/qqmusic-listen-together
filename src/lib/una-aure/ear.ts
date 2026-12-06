import type { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { enqueueJob } from "../jobs.ts";
import { nowMs } from "../time.ts";
import { ensureCachedFile } from "./media.ts";
import { lyrics as fetchLyrics } from "./qq.ts";
import { analyzeSignalFile, type SignalSummary } from "./signal.ts";
import { callListenModel, getListenModelConfig, type ModelRequestFn } from "./ear-model.ts";
import { emitUnaEvent } from "./events.ts";
import { fitEarTimeline, readEar, saveSongMeta } from "./store.ts";
import type { EarRecord, EarSegment, Line, Player, Song } from "./types.ts";

export const UNA_EAR_KIND = "una_ear";
const MAX_AUDIO_BYTES = 18 * 1024 * 1024;
const TIMEOUT_MS = 60_000;

export type UnaEarPayload = {
  mid: string;
  title: string;
  artist: string;
  seconds: number;
};

const AUTO_EAR_META_KEY = "ear_auto_analyze";

export function isAutoEarEnabled(db: DatabaseSync): boolean {
  const row = db.prepare("SELECT value FROM db_meta WHERE key = ?").get(AUTO_EAR_META_KEY) as
    | { value: string }
    | undefined;
  return row ? row.value !== "0" : true;
}

export function setAutoEarEnabled(db: DatabaseSync, enabled: boolean): void {
  db.prepare(
    "INSERT INTO db_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  ).run(AUTO_EAR_META_KEY, enabled ? "1" : "0");
}

function withTimeout(
  outer: AbortSignal | undefined,
  ms: number,
): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const signal = outer ? AbortSignal.any([outer, controller.signal]) : controller.signal;
  return { signal, done: () => clearTimeout(timer) };
}

export function listeningTogether(db: DatabaseSync, player: Player): boolean {
  return Boolean(player.play && player.queue[player.index]) && isAutoEarEnabled(db);
}

export function enqueueSongEar(
  db: DatabaseSync,
  song: Song,
  reason: "listen" | "play",
  at = nowMs(),
): { queued: boolean; existing: EarRecord | null } {
  saveSongMeta(db, song, at);
  const existing = readEar(db, song.mid);
  if (existing?.status === "done") return { queued: false, existing };
  if (reason === "play" && !isAutoEarEnabled(db)) return { queued: false, existing };

  if (!existing || existing.status === "failed") {
    db.prepare(
      `INSERT INTO una_ear(mid, title, artist, status, signal, segments, summary, model, error, updated_at)
       VALUES(?,?,?,'pending','','[]','','','',?)
       ON CONFLICT(mid) DO UPDATE SET status='pending', error='', updated_at=excluded.updated_at`,
    ).run(song.mid, song.title, song.artist, at);
  }
  enqueueJob(db, {
    kind: UNA_EAR_KIND,
    dedupeKey: `${UNA_EAR_KIND}:${song.mid}`,
    dueAt: at,
    expiresAt: at + 2 * 3600 * 1000,
    payload: {
      mid: song.mid,
      title: song.title,
      artist: song.artist,
      seconds: song.seconds,
    } satisfies UnaEarPayload,
    maxAttempts: 2,
    at,
  });
  return { queued: true, existing: readEar(db, song.mid) };
}

const audioEarPrompt = (seconds: number) =>
  "Listen to the full song and describe how it feels over time in natural Chinese for a companion listening together. " +
  (seconds > 0 ? `The song is ${seconds}s long; segment times must stay within 0-${seconds}s. ` : "") +
  "Focus on melody contour, vocal texture, when the chorus enters, where the arrangement gets sparse or full. " +
  "Do NOT mention BPM numbers, musical keys, Hz, or technical audio terms. " +
  'Reply JSON only: {"summary": one Chinese sentence (<=36 chars), "segments": [{"start": sec, "end": sec, "text": short Chinese phrase (<=26 chars)}]} (5 to 8 contiguous segments covering the whole song).';

function fallbackTextPrompt(payload: UnaEarPayload, sig: SignalSummary | null, lrc: Line[]): string {
  const segLines = sig
    ? sig.segments.map((s) => `${s.start}-${s.end}s: energy=${s.energy}, ${s.mood}`).join("; ")
    : "unknown";
  const lyricSample = lrc
    .slice(0, 24)
    .map((l) => `[${Math.floor(l.at)}s]${l.text}`)
    .join(" / ");
  return (
    `Song: ${payload.title} - ${payload.artist} (${payload.seconds || sig?.duration || 0}s). ` +
    `Acoustic contour: ${sig?.brief || "n/a"}; sections: ${segLines}. ` +
    `Lyrics excerpt: ${lyricSample || "instrumental"}. ` +
    "Write natural Chinese listening impressions over time (melody, atmosphere, chorus build, sparse/full shifts). " +
    "Do NOT mention BPM, keys, or technical terms. " +
    'Reply JSON only: {"summary": one Chinese sentence (<=36 chars), "segments": [{"start": sec, "end": sec, "text": short Chinese phrase (<=26 chars)}]}.'
  );
}

export function parseEarJson(raw: string): { summary: string; segments: EarSegment[] } | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let obj: { summary?: unknown; segments?: unknown };
  try {
    obj = JSON.parse(raw.slice(start, end + 1)) as typeof obj;
  } catch {
    return null;
  }
  const summary = typeof obj.summary === "string" ? obj.summary.trim().slice(0, 80) : "";
  const segs: EarSegment[] = [];
  if (Array.isArray(obj.segments)) {
    for (const item of obj.segments) {
      if (!item || typeof item !== "object") continue;
      const r = item as { start?: unknown; end?: unknown; text?: unknown };
      const s = Number(r.start);
      const e = Number(r.end);
      const t = typeof r.text === "string" ? r.text.trim().slice(0, 60) : "";
      if (Number.isFinite(s) && Number.isFinite(e) && e > s && t) {
        segs.push({ start: Math.max(0, Math.round(s)), end: Math.round(e), text: t });
      }
    }
  }
  if (!summary && segs.length === 0) return null;
  return { summary: summary || segs[0]?.text || "", segments: segs.sort((a, b) => a.start - b.start) };
}

function segmentsFromSignal(sig: SignalSummary): { summary: string; segments: EarSegment[] } {
  return {
    summary: sig.brief,
    segments: sig.segments.map((s) => ({ start: s.start, end: s.end, text: s.mood })),
  };
}

export async function analyzeSongEar(
  db: DatabaseSync,
  payload: UnaEarPayload,
  deps: {
    request?: ModelRequestFn;
    signal?: AbortSignal;
    now?: () => number;
  } = {},
): Promise<{ mid: string; status: "done" | "failed"; model: string }> {
  const now = deps.now ?? nowMs;
  const existing = readEar(db, payload.mid);
  if (existing?.status === "done") return { mid: payload.mid, status: "done", model: existing.model };

  db.prepare(
    `INSERT INTO una_ear(mid, title, artist, status, signal, segments, summary, model, error, updated_at)
     VALUES(?,?,?,'running','','[]','','','',?)
     ON CONFLICT(mid) DO UPDATE SET status='running', error='', updated_at=excluded.updated_at`,
  ).run(payload.mid, payload.title, payload.artist, now());
  emitUnaEvent("live");

  let sig: SignalSummary | null = null;
  let audioFile: { path: string; type: string; size: number } | null = null;
  try {
    audioFile = await ensureCachedFile(payload.mid);
    sig = await analyzeSignalFile(audioFile.path, deps.signal);
  } catch (err) {
    console.warn(`[audimus:ear] signal/cache skipped mid=${payload.mid}:`, (err as Error).message);
  }

  let lrc: Line[] = [];
  try {
    lrc = await fetchLyrics(payload.mid);
  } catch {
    lrc = [];
  }

  const cfg = getListenModelConfig(db);
  let parsed: { summary: string; segments: EarSegment[] } | null = null;
  let usedModel = "";

  if (cfg.enabled && cfg.hasKey) {
    if (audioFile && audioFile.size > 0 && audioFile.size <= MAX_AUDIO_BYTES) {
      const limit = withTimeout(deps.signal, TIMEOUT_MS);
      try {
        const bytes = readFileSync(audioFile.path);
        const out = await callListenModel(db, {
          prompt: audioEarPrompt(Math.round(payload.seconds || sig?.duration || 0)),
          audio: { mediaType: audioFile.type, base64: bytes.toString("base64") },
          maxTokens: 900,
          signal: limit.signal,
          request: deps.request,
        });
        if (out) {
          parsed = parseEarJson(out.text);
          if (parsed) usedModel = out.model;
        }
      } catch (err) {
        console.warn(`[audimus:ear] audio model failed mid=${payload.mid}:`, (err as Error).message);
      } finally {
        limit.done();
      }
    }

    if (!parsed && (sig || lrc.length > 0)) {
      const limit = withTimeout(deps.signal, TIMEOUT_MS);
      try {
        const out = await callListenModel(db, {
          prompt: fallbackTextPrompt(payload, sig, lrc),
          maxTokens: 800,
          signal: limit.signal,
          request: deps.request,
        });
        if (out) {
          parsed = parseEarJson(out.text);
          if (parsed) usedModel = `${out.model}:fallback`;
        }
      } catch (err) {
        console.warn(`[audimus:ear] text fallback failed mid=${payload.mid}:`, (err as Error).message);
      } finally {
        limit.done();
      }
    }
  }

  if (!parsed && sig) {
    parsed = segmentsFromSignal(sig);
    usedModel = "signal-only";
  }

  if (!parsed && lrc.length > 0) {
    // Graceful fallback when neither ffmpeg nor Listen Model is configured
    const dur = Math.max(30, payload.seconds || Math.ceil((lrc.at(-1)?.at ?? 120) + 15));
    const sampleSegs: EarSegment[] = lrc
      .filter((l) => l.text.trim())
      .slice(0, 6)
      .map((l, idx, arr) => ({
        start: Math.max(0, Math.floor(l.at)),
        end: Math.max(
          Math.floor(l.at) + 5,
          Math.floor(arr[idx + 1]?.at ?? dur),
        ),
        text: l.text.trim().slice(0, 26),
      }))
      .filter((s) => s.end > s.start);
    if (sampleSegs.length > 0) {
      parsed = {
        summary: `《${payload.title}》歌词片段（未启用本地解码或听歌模型）`,
        segments: sampleSegs,
      };
      usedModel = "lyrics-fallback";
    }
  }

  if (!parsed) {
    db.prepare("UPDATE una_ear SET status='failed', error=?, updated_at=? WHERE mid=?").run(
      "无法分析这首歌",
      now(),
      payload.mid,
    );
    emitUnaEvent("live");
    return { mid: payload.mid, status: "failed", model: "" };
  }

  parsed.segments = fitEarTimeline(parsed.segments, payload.seconds || sig?.duration || 0);
  db.prepare(
    `UPDATE una_ear
        SET status='done', signal=?, segments=?, summary=?, model=?, error='', updated_at=?
      WHERE mid=?`,
  ).run(
    sig ? JSON.stringify(sig) : "",
    JSON.stringify(parsed.segments),
    parsed.summary,
    usedModel,
    now(),
    payload.mid,
  );
  emitUnaEvent("live");
  return { mid: payload.mid, status: "done", model: usedModel };
}

/**
 * Waits briefly (default 2s) for ear analysis so `listen` MCP tool returns fast without hanging
 * MCP clients (`claude.ai` / `ChatGPT`). Subsequent `listen_result` or `now_playing` reads finished impressions.
 */
export async function waitForEar(
  db: DatabaseSync,
  mid: string,
  timeoutMs = 2_000,
): Promise<EarRecord | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const rec = readEar(db, mid);
    if (rec?.status === "done") return rec;
    if (rec?.status === "failed") return null;
    await new Promise((r) => setTimeout(r, 150));
  }
  const final = readEar(db, mid);
  return final?.status === "done" ? final : null;
}

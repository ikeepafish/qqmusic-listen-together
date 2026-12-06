import { randomUUID } from "node:crypto";
import type { HttpBindings } from "@hono/node-server";
import { RESPONSE_ALREADY_SENT } from "@hono/node-server/utils/response";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono, type Context } from "hono";
import { z } from "zod";

import { getDb } from "../lib/db.ts";
import { verifyMcpBearer, verifyMcpPathSecret } from "../lib/secrets.ts";
import { formatHm, formatSlashDate, zonedParts } from "../lib/time.ts";
import { act } from "../lib/una-aure/actions.ts";
import { enqueueSongEar, listeningTogether, waitForEar } from "../lib/una-aure/ear.ts";
import { emitUnaEvent } from "../lib/una-aure/events.ts";
import { fmtSec, noteSpan } from "../lib/una-aure/note-lines.ts";
import {
  albumSongs,
  detail,
  favAlbums,
  followedSingers,
  koreaChart,
  lyrics as fetchLyrics,
  playlist,
  playlists,
  recentPlayQQ,
  recommend,
  searchByKind,
  singerAlbums,
  singerSongs,
  song,
  type SearchKind,
} from "../lib/una-aure/qq.ts";
import {
  collect,
  earBasis,
  earLineAt,
  getDisplayNames,
  getPublicUrl,
  keepHisSong,
  listeningStats,
  listHisHeard,
  listHisKeep,
  listNotes,
  listOurs,
  listRecent,
  listSharesForHim,
  markHisListenDelivered,
  mergeRecent,
  readEar,
  readMailbox,
  readPlayer,
  readSongMeta,
  recordHisListen,
  saveShare,
  unkeepHisSong,
} from "../lib/una-aure/store.ts";
import type { EarRecord, Song } from "../lib/una-aure/types.ts";

type AuthKind = "bearer" | "path";

const LISTEN_DEADLINE_MS = 8_000;

function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("QQ 音乐响应太慢，稍后再试")), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

const PAGE = 30;
const SINGER_PAGE = 50;
const nextOf = (offset: number, total: number) =>
  offset + PAGE < total ? { next: offset + PAGE } : {};
const slim = (s: Song) => ({ mid: s.mid, title: s.title, artist: s.artist });

function fmtDay(ts: number): string {
  const z = zonedParts(ts);
  return formatSlashDate(z.year, z.month, z.day);
}

function fmtStamp(ts: number): string {
  return `${fmtDay(ts)} ${formatHm(ts)}`;
}

function textResult(payload: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: typeof payload === "string" ? payload : JSON.stringify(payload),
      },
    ],
  };
}

function errorResult(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

function statsSummary(range: "week" | "month") {
  const db = getDb();
  const songs = listeningStats(db, range, "song");
  const artists = listeningStats(db, range, "artist");
  return {
    hours: songs.hours,
    songs: songs.items.slice(0, 5).map((i) => ({
      title: i.name,
      artist: i.sub ?? "",
      plays: i.count,
    })),
    artists: artists.items.slice(0, 5).map((i) => ({ name: i.name, plays: i.count })),
  };
}

const READ_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
} as const;

const WRITE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
} as const;

/**
 * Builds an MCP server instance with all 21 Audimus tools.
 * Note: `like_song` and `follow_singer` are intentionally NEVER registered so AI cannot alter
 * the user's QQ Music account state.
 */
export function createAudimusMcpServer(): McpServer {
  const server = new McpServer({
    name: "audimus",
    version: "0.1.0",
  });

  /* ───────────────────────── READ TOOLS (9) ───────────────────────── */

  server.registerTool(
    "now_playing",
    {
      description:
        "Get current shared player status, active song, current lyric line, and acoustic/listening impressions.",
      annotations: READ_ANNOTATIONS,
    },
    async () => {
      const db = getDb();
      const names = getDisplayNames(db);
      const p = readPlayer(db);
      const cur = p.queue[p.index];
      if (!cur) {
        return textResult({
          playing: false,
          mode: p.mode,
          queueLength: 0,
          song: null,
        });
      }
      const ear = readEar(db, cur.song.mid);
      const basis = earBasis(ear);
      const feel = earLineAt(ear, p.pos);
      const curLine = cur.lyrics
        .filter((l) => l.text.trim() && l.at <= p.pos + 0.5)
        .at(-1);

      return textResult({
        playing: p.play,
        together: listeningTogether(db, p),
        mode: p.mode,
        index: p.index,
        queueLength: p.queue.length,
        pos: Math.round(p.pos),
        song: {
          ...slim(cur.song),
          seconds: cur.song.seconds,
          pickedBy: cur.by === "她" ? names.userName : names.aiName,
        },
        ...(curLine
          ? {
              currentLine: {
                at: Math.round(curLine.at),
                text: curLine.text,
                ...(curLine.trans ? { trans: curLine.trans } : {}),
              },
            }
          : {}),
        ...(ear
          ? {
              ear: {
                status: ear.status,
                ...(basis ? { basis } : {}),
                ...(feel ? { currentFeel: feel } : {}),
                ...(ear.summary ? { summary: ear.summary } : {}),
              },
            }
          : {}),
      });
    },
  );

  server.registerTool(
    "search",
    {
      description: "Search QQ Music for songs, singers, albums, or playlists.",
      inputSchema: {
        query: z.string().min(1).max(100).describe("Search keywords"),
        kind: z
          .enum(["song", "singer", "album", "playlist"])
          .optional()
          .describe("Result category (defaults to song)"),
      },
      annotations: READ_ANNOTATIONS,
    },
    async ({ query, kind }) => {
      try {
        const k: SearchKind = kind ?? "song";
        const r = await searchByKind(query, k);
        const list =
          k === "song"
            ? r.songs?.map(slim)
            : k === "singer"
              ? r.singers
              : k === "album"
                ? r.albums
                : r.playlists;
        return textResult((list ?? []).slice(0, 15));
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Search failed");
      }
    },
  );

  server.registerTool(
    "browse",
    {
      description:
        "Browse shelves (recent, liked, lists, singers, korea, daily, echoes, kept, heard, shares, stats, fav_albums) or inspect a singer/album by mid.",
      inputSchema: {
        shelf: z
          .enum([
            "recent",
            "liked",
            "lists",
            "singers",
            "korea",
            "daily",
            "echoes",
            "kept",
            "heard",
            "shares",
            "stats",
            "fav_albums",
            "ours",
            "his_keep",
            "his_heard",
          ])
          .optional()
          .describe("Shelf to browse"),
        singerMid: z.string().optional().describe("Singer mid to list top songs and albums"),
        albumMid: z.string().optional().describe("Album mid to list tracks"),
        offset: z.number().int().min(0).optional().describe("Pagination offset (default 0)"),
      },
      annotations: READ_ANNOTATIONS,
    },
    async ({ shelf, singerMid, albumMid, offset: rawOffset }) => {
      const db = getDb();
      const names = getDisplayNames(db);
      const offset = Math.max(0, Math.floor(rawOffset ?? 0));
      try {
        if (singerMid) {
          const [hot, albums] = await Promise.allSettled([
            singerSongs(singerMid, "hot", 0, 20),
            singerAlbums(singerMid, 0, 30),
          ]);
          if (hot.status === "rejected" && albums.status === "rejected") throw hot.reason;
          return textResult({
            songs: hot.status === "fulfilled" ? hot.value.songs.map(slim) : [],
            albums:
              albums.status === "fulfilled"
                ? albums.value.albums.map((a) => ({
                    mid: a.mid,
                    name: a.name,
                    date: a.publishDate,
                  }))
                : [],
          });
        }
        if (albumMid) {
          const r = await albumSongs(albumMid);
          return textResult({ total: r.total, songs: r.songs.map(slim) });
        }

        const kind = shelf ?? "recent";
        if (kind === "recent") {
          const qqList = await recentPlayQQ().catch(() => []);
          return textResult(mergeRecent(listRecent(db, 20), qqList, 20).map((r) => slim(r.song)));
        }
        if (kind === "singers") {
          const r = await followedSingers(offset, SINGER_PAGE);
          return textResult({
            total: r.total,
            offset,
            ...(r.hasMore ? { next: offset + r.singers.length } : {}),
            singers: r.singers,
          });
        }
        if (kind === "liked") {
          const r = await playlist("liked", offset);
          return textResult({
            total: r.total,
            offset,
            ...nextOf(offset, r.total),
            songs: r.songs.slice(0, PAGE).map(slim),
          });
        }
        if (kind === "echoes" || kind === "ours") {
          const all = listOurs(db);
          return textResult({
            total: all.length,
            offset,
            ...nextOf(offset, all.length),
            songs: all.slice(offset, offset + PAGE).map((o) => ({
              ...slim(o.song),
              tags: o.tags,
            })),
          });
        }
        if (kind === "fav_albums") {
          const list = await favAlbums();
          return textResult(list.map((a) => ({ mid: a.mid, name: a.name, artist: a.artist })));
        }
        if (kind === "shares") {
          const list = listSharesForHim(db).map((t) => ({
            ...slim(t.song),
            by: t.sender === "her" ? names.userName : names.aiName,
            at: fmtStamp(t.createdAt),
            ...(t.pos > 0 ? { from: fmtSec(t.pos) } : {}),
            ...(t.lyrics.length ? { lines: t.lyrics.map((l) => l.text) } : {}),
            ...(t.note ? { note: t.note } : {}),
          }));
          return textResult(list);
        }
        if (kind === "heard" || kind === "his_heard") {
          return textResult(
            listHisHeard(db, PAGE).map((h) => ({
              ...slim(h.song),
              at: fmtStamp(h.at),
              ...(h.summary ? { summary: h.summary } : {}),
            })),
          );
        }
        if (kind === "kept" || kind === "his_keep") {
          return textResult(listHisKeep(db, 50).map(slim));
        }
        if (kind === "stats") {
          return textResult({ week: statsSummary("week"), month: statsSummary("month") });
        }
        if (kind === "daily") {
          return textResult((await recommend()).slice(0, 30).map(slim));
        }
        if (kind === "korea") {
          const chart = await koreaChart();
          return textResult(
            chart.items.slice(0, 30).map((c) => ({
              rank: c.rank,
              ...slim(c.song),
            })),
          );
        }
        if (kind === "lists") {
          return textResult(
            (await playlists()).map((p) => ({
              id: p.id,
              title: p.title,
              count: p.count,
              kind: p.kind,
            })),
          );
        }
        return errorResult("Unknown shelf");
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Browse failed");
      }
    },
  );

  server.registerTool(
    "get_list",
    {
      description:
        'Get tracks in a playlist, album, or singer catalog (or "liked" for Liked Songs).',
      inputSchema: {
        kind: z
          .enum(["playlist", "album", "singer"])
          .optional()
          .describe("Source type (defaults to playlist)"),
        id: z
          .string()
          .optional()
          .describe('Playlist ID, album mid, singer mid, or "liked"'),
        listId: z
          .string()
          .optional()
          .describe('Alias for playlist ID (or "liked")'),
        order: z
          .enum(["hot", "new"])
          .optional()
          .describe('Sort order when kind="singer" (defaults to hot)'),
        offset: z.number().int().min(0).optional().describe("Pagination offset (default 0)"),
      },
      annotations: READ_ANNOTATIONS,
    },
    async ({ kind, id, listId, order, offset: rawOffset }) => {
      const targetId = (id ?? listId ?? "").trim();
      if (!targetId) return errorResult("Provide id (playlist ID, album mid, or singer mid)");
      try {
        const offset = Math.max(0, Math.floor(rawOffset ?? 0));
        const k = kind ?? "playlist";
        if (k === "album") {
          const r = await albumSongs(targetId);
          return textResult({
            total: r.total,
            offset,
            ...nextOf(offset, r.total),
            songs: r.songs.slice(offset, offset + PAGE).map(slim),
          });
        }
        if (k === "singer") {
          const r = await singerSongs(targetId, order === "new" ? "new" : "hot", offset, PAGE);
          return textResult({
            total: r.total,
            offset,
            ...nextOf(offset, r.total),
            songs: r.songs.map(slim),
          });
        }
        const r = await playlist(targetId, offset);
        return textResult({
          total: r.total,
          offset,
          ...nextOf(offset, r.total),
          songs: r.songs.slice(0, PAGE).map(slim),
        });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Failed to load list");
      }
    },
  );

  server.registerTool(
    "get_queue",
    {
      description: "Get the shared playback queue with item indexes and keys for queue_remove.",
      annotations: READ_ANNOTATIONS,
    },
    async () => {
      const db = getDb();
      const names = getDisplayNames(db);
      const p = readPlayer(db);
      return textResult({
        index: p.index,
        mode: p.mode,
        playing: p.play,
        queue: p.queue.map((e, i) => ({
          index: i,
          key: e.key,
          mid: e.song.mid,
          title: e.song.title,
          artist: e.song.artist,
          by: e.by === "她" ? names.userName : names.aiName,
        })),
      });
    },
  );

  server.registerTool(
    "get_lyrics",
    {
      description:
        "Get timestamped lyrics (with translation and attached lyric notes) for a song. Defaults to the currently playing song.",
      inputSchema: {
        mid: z.string().optional().describe("Song mid (omit for current song)"),
      },
      annotations: READ_ANNOTATIONS,
    },
    async ({ mid: rawMid }) => {
      const db = getDb();
      const names = getDisplayNames(db);
      const p = readPlayer(db);
      const cur = p.queue[p.index];
      const targetMid = rawMid?.trim() || cur?.song.mid || "";
      if (!targetMid) return errorResult("队列还是空的，也没指定歌曲编号");
      try {
        const rawLines =
          cur && cur.song.mid === targetMid && cur.lyrics.length > 0
            ? cur.lyrics
            : await fetchLyrics(targetMid);
        const lines: { index: number; at: number; text: string; trans?: string; notes?: string[] }[] =
          rawLines.map((l, idx) => ({
            index: idx,
            at: Math.round(l.at * 10) / 10,
            text: l.text,
            ...(l.trans ? { trans: l.trans } : {}),
          }));
        const loose: string[] = [];
        for (const n of listNotes(db, targetMid)) {
          const at = n.lines?.length ? n.lines[n.lines.length - 1]!.at : n.stamp;
          const authorName = n.author === "她" ? names.userName : names.aiName;
          const noteText = `${authorName} ${fmtDay(n.createdAt)}: ${n.body}`;
          let hit = -1;
          for (let i = 0; i < lines.length && lines[i]!.at <= at + 0.5; i++) hit = i;
          if (hit < 0) loose.push(noteText);
          else (lines[hit]!.notes ??= []).push(noteText);
        }
        return textResult(loose.length ? { lines, notes: loose } : lines);
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Failed to load lyrics");
      }
    },
  );

  server.registerTool(
    "get_notes",
    {
      description:
        "Get lyric notes left on a song (defaults to currently playing song).",
      inputSchema: {
        mid: z.string().optional().describe("Song mid (omit for current song)"),
      },
      annotations: READ_ANNOTATIONS,
    },
    async ({ mid: rawMid }) => {
      const db = getDb();
      const names = getDisplayNames(db);
      const p = readPlayer(db);
      const cur = p.queue[p.index];
      const targetMid = rawMid?.trim() || cur?.song.mid || "";
      if (!targetMid) return errorResult("队列还是空的，也没指定歌曲编号");
      const notes = listNotes(db, targetMid).map((n) => ({
        id: n.id,
        by: n.author === "她" ? names.userName : names.aiName,
        at: fmtStamp(n.createdAt),
        stamp: Math.round(n.stamp),
        ...(n.lines?.length ? { quote: noteSpan(n.lines) } : {}),
        text: n.body,
      }));
      return textResult(notes);
    },
  );

  server.registerTool(
    "check_mailbox",
    {
      description:
        "Read shared song cards (excluding future scheduled surprises) and recent lyric notes.",
      inputSchema: {
        limit: z.number().int().min(1).max(50).optional().describe("Max items per category (default 20)"),
      },
      annotations: READ_ANNOTATIONS,
    },
    async ({ limit }) => {
      const db = getDb();
      const box = readMailbox(db, limit ?? 20);
      return textResult({
        shares: box.shares.map((s) => ({
          ...s,
          at: fmtStamp(s.at),
        })),
        notes: box.notes.map((n) => ({
          ...n,
          at: fmtStamp(n.at),
        })),
      });
    },
  );

  server.registerTool(
    "listen_result",
    {
      description:
        "Read acoustic and listening impressions for a song previously started with listen (or currently playing).",
      inputSchema: {
        mid: z.string().optional().describe("Song mid (defaults to latest listened or current song)"),
      },
      annotations: READ_ANNOTATIONS,
    },
    async ({ mid: rawMid }) => {
      const db = getDb();
      let targetMid = rawMid?.trim() || "";
      if (!targetMid) {
        const lastHis = db
          .prepare("SELECT mid FROM una_his_listen ORDER BY requested_at DESC LIMIT 1")
          .get() as { mid: string } | undefined;
        const p = readPlayer(db);
        targetMid = lastHis?.mid || p.queue[p.index]?.song.mid || "";
      }
      if (!targetMid) return errorResult("没有指定歌曲编号");
      const rec = readEar(db, targetMid);
      if (!rec) {
        return textResult({ mid: targetMid, status: "not_started" });
      }
      if (rec.status === "done") {
        return textResult({
          mid: rec.mid,
          song: `${rec.title} - ${rec.artist}`,
          status: "done",
          basis: earBasis(rec),
          summary: rec.summary,
          segments: rec.segments,
        });
      }
      return textResult({
        mid: rec.mid,
        song: `${rec.title} - ${rec.artist}`,
        status: rec.status,
        ...(rec.error ? { error: rec.error } : {}),
      });
    },
  );

  /* ───────────────────────── WRITE TOOLS (12) ───────────────────────── */

  server.registerTool(
    "listen",
    {
      description:
        "Silently listen to a song yourself without changing playback. Returns cached impressions immediately or starts background analysis and returns quickly; call listen_result after a few seconds if status is listening.",
      inputSchema: {
        mid: z.string().min(4).max(32).describe("Song mid"),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ mid }) => {
      const db = getDb();
      const doneResult = (s: Song, rec: EarRecord) =>
        textResult({
          status: "done",
          mid: s.mid,
          song: `${s.title} - ${s.artist}`,
          basis: earBasis(rec),
          summary: rec.summary,
          segments: rec.segments,
        });
      try {
        // Fast path: a finished listen for a song we already know needs no call to QQ at all.
        const known = readSongMeta(db, mid);
        const cached = known ? readEar(db, mid) : null;
        if (known && cached?.status === "done") {
          recordHisListen(db, known, true);
          emitUnaEvent("all");
          return doneResult(known, cached);
        }
        // One deadline for the whole call (QQ lookup included), so a slow upstream or DNS
        // can never hold the MCP client past it.
        const s = known ?? song(await withDeadline(detail(mid), LISTEN_DEADLINE_MS));
        const existing = readEar(db, s.mid);
        if (existing?.status === "done") {
          recordHisListen(db, s, true);
          emitUnaEvent("all");
          return doneResult(s, existing);
        }
        const listenId = recordHisListen(db, s, false);
        enqueueSongEar(db, s, "listen");
        emitUnaEvent("all");
        const ready = await waitForEar(db, s.mid, 2_000);
        if (ready?.status === "done") {
          markHisListenDelivered(db, listenId);
          return doneResult(s, ready);
        }
        return textResult({
          status: "listening",
          mid: s.mid,
          song: `${s.title} - ${s.artist}`,
          message: `Started listening to "${s.title}". Call listen_result(mid="${s.mid}") shortly to read full impressions.`,
        });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Failed to listen to song");
      }
    },
  );

  server.registerTool(
    "play",
    {
      description: "Play a song right now in the shared player.",
      inputSchema: {
        mid: z.string().min(4).max(32).describe("Song mid to play immediately"),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ mid }) => {
      try {
        const r = await act(getDb(), "pick", { mid }, "他");
        return textResult({ ok: true, playing: r.title });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Play failed");
      }
    },
  );

  server.registerTool(
    "queue_add",
    {
      description: "Append a song to the end of the shared playback queue.",
      inputSchema: {
        mid: z.string().min(4).max(32).describe("Song mid"),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ mid }) => {
      try {
        const r = await act(getDb(), "queue", { mid }, "他");
        return textResult({ ok: true, title: r.title, alreadyInQueue: r.dup });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Failed to add to queue");
      }
    },
  );

  server.registerTool(
    "play_next",
    {
      description:
        "Insert a song right after the currently playing track without interrupting current playback.",
      inputSchema: {
        mid: z.string().min(4).max(32).describe("Song mid"),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ mid }) => {
      try {
        const r = await act(getDb(), "next-up", { mid }, "他");
        return textResult({ ok: true, title: r.title });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Failed to schedule next song");
      }
    },
  );

  server.registerTool(
    "queue_remove",
    {
      description: "Remove a track from the queue by index (from get_queue) or entry key.",
      inputSchema: {
        index: z.number().int().min(0).optional().describe("Queue index from get_queue"),
        key: z.string().optional().describe("Queue entry key from get_queue"),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ index, key }) => {
      if (index === undefined && !key) {
        return errorResult("Provide either index or key");
      }
      try {
        const r = await act(getDb(), "remove", { index, key }, "他");
        return textResult({ ok: true, nowPlaying: r.title });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Failed to remove from queue");
      }
    },
  );

  server.registerTool(
    "queue_clear",
    {
      description: "Clear upcoming songs in the queue while keeping the currently playing song.",
      annotations: WRITE_ANNOTATIONS,
    },
    async () => {
      try {
        const r = await act(getDb(), "clear", {}, "他");
        return textResult({ ok: true, nowPlaying: r.title });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Failed to clear queue");
      }
    },
  );

  server.registerTool(
    "control",
    {
      description: "Control shared playback: play, pause, prev, next, seek, or mode.",
      inputSchema: {
        action: z.enum(["play", "pause", "prev", "next", "seek", "mode"]),
        pos: z.number().min(0).optional().describe("Target position in seconds (required for seek)"),
        mode: z
          .enum(["order", "shuffle", "single"])
          .optional()
          .describe("Playback mode (required when action='mode')"),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ action, pos, mode }) => {
      try {
        const r = await act(getDb(), action, { pos, mode }, "他");
        return textResult({ ok: true, action, nowPlaying: r.title });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Control failed");
      }
    },
  );

  server.registerTool(
    "leave_note",
    {
      description:
        "Leave a lyric note on a song (defaults to current song). Specify line indexes from get_lyrics or timestamp `at` in seconds.",
      inputSchema: {
        text: z.string().min(1).max(1200).describe("Note content"),
        mid: z.string().optional().describe("Song mid (omit for current song)"),
        at: z.number().min(0).optional().describe("Timestamp in seconds"),
        lines: z
          .array(z.number().int().min(0))
          .optional()
          .describe("Lyric line indexes from get_lyrics"),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ text, mid, at, lines: lineIndexes }) => {
      const db = getDb();
      try {
        const p = readPlayer(db);
        const cur = p.queue[p.index];
        const targetMid = mid?.trim() || cur?.song.mid || "";
        if (!targetMid) return errorResult("队列还是空的，也没指定歌曲编号");

        let pickedLines: { i: number; at: number; text: string }[] | undefined;
        if (lineIndexes && lineIndexes.length > 0) {
          const allLyrics =
            cur && cur.song.mid === targetMid && cur.lyrics.length > 0
              ? cur.lyrics
              : await fetchLyrics(targetMid).catch(() => []);
          const uniq = [...new Set(lineIndexes)].filter((i) => i >= 0 && i < allLyrics.length).sort((a, b) => a - b);
          if (uniq.length > 0) {
            pickedLines = uniq.map((i) => ({
              i,
              at: allLyrics[i]!.at,
              text: allLyrics[i]!.text,
            }));
          }
        }
        const r = await act(
          db,
          "note",
          { text, mid: targetMid, at, ...(pickedLines ? { lines: pickedLines } : {}) },
          "他",
        );
        return textResult({ ok: true, note: r.text ?? r.title });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Failed to leave note");
      }
    },
  );

  server.registerTool(
    "save_to_echoes",
    {
      description: "Save a song (defaults to currently playing song) to the shared Echoes shelf.",
      inputSchema: {
        mid: z.string().optional().describe("Song mid (omit for current song)"),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ mid: rawMid }) => {
      const db = getDb();
      try {
        const p = readPlayer(db);
        const cur = p.queue[p.index];
        const targetMid = rawMid?.trim() || cur?.song.mid || "";
        if (!targetMid) return errorResult("队列还是空的，也没指定歌曲编号");
        const s =
          cur && cur.song.mid === targetMid ? cur.song : song(await detail(targetMid));
        collect(db, s, "ours");
        emitUnaEvent("home");
        return textResult({ ok: true, saved: s.title });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Failed to save to Echoes");
      }
    },
  );

  server.registerTool(
    "keep",
    {
      description:
        "Save a song (defaults to current song) to your own Kept shelf inside Audimus (does not touch QQ Music account).",
      inputSchema: {
        mid: z.string().optional().describe("Song mid (omit for current song)"),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ mid: rawMid }) => {
      const db = getDb();
      try {
        const p = readPlayer(db);
        const cur = p.queue[p.index];
        const targetMid = rawMid?.trim() || cur?.song.mid || "";
        if (!targetMid) return errorResult("队列还是空的，也没指定歌曲编号");
        const s =
          cur && cur.song.mid === targetMid ? cur.song : song(await detail(targetMid));
        keepHisSong(db, s);
        emitUnaEvent("home");
        return textResult({ ok: true, kept: s.title });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Failed to keep song");
      }
    },
  );

  server.registerTool(
    "unkeep",
    {
      description: "Remove a song from your Kept shelf.",
      inputSchema: {
        mid: z.string().min(4).max(32).describe("Song mid"),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ mid }) => {
      const db = getDb();
      const removed = unkeepHisSong(db, mid.trim());
      if (removed) emitUnaEvent("home");
      return textResult({ ok: true, removed });
    },
  );

  server.registerTool(
    "share_song",
    {
      description:
        "Send a song ticket card (with optional lyric lines and note) to the Shares shelf without altering playback.",
      inputSchema: {
        mid: z.string().optional().describe("Song mid (omit for current song)"),
        note: z.string().max(2000).optional().describe("Optional message written on the ticket"),
        lines: z
          .array(z.number().int().min(0))
          .optional()
          .describe("Optional lyric line indexes from get_lyrics to quote on the card"),
        at: z.number().min(0).optional().describe("Optional lyric timestamp in seconds"),
        pos: z.number().min(0).optional().describe("Optional playback position in seconds"),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ mid: rawMid, note, lines: lineIndexes, at, pos: rawPos }) => {
      const db = getDb();
      try {
        const p = readPlayer(db);
        const cur = p.queue[p.index];
        const targetMid = rawMid?.trim() || cur?.song.mid || "";
        if (!targetMid) return errorResult("缺少歌曲编号");
        const s =
          cur && cur.song.mid === targetMid ? cur.song : song(await detail(targetMid));
        const allLyrics =
          cur && cur.song.mid === targetMid && cur.lyrics.length > 0
            ? cur.lyrics
            : await fetchLyrics(targetMid, s.id).catch(() => []);
        const pickedLyrics: { text: string; trans?: string }[] = [];
        if (Array.isArray(lineIndexes) && lineIndexes.length > 0) {
          const picked = [
            ...new Set(
              lineIndexes
                .slice(0, 400)
                .filter((i) => Number.isInteger(i) && i >= 0 && i < allLyrics.length),
            ),
          ].sort((a, b) => a - b);
          for (const i of picked) {
            const hit = allLyrics[i]!;
            pickedLyrics.push({ text: hit.text, ...(hit.trans ? { trans: hit.trans } : {}) });
          }
        } else if (at !== undefined && Number.isFinite(at)) {
          const hit = allLyrics.find((l) => Math.abs(l.at - at) <= 1.5);
          if (hit) pickedLyrics.push({ text: hit.text, ...(hit.trans ? { trans: hit.trans } : {}) });
        }
        const pos =
          rawPos !== undefined && Number.isFinite(rawPos)
            ? rawPos
            : at !== undefined && Number.isFinite(at)
              ? at
              : cur && cur.song.mid === targetMid
                ? p.pos
                : 0;
        const ticket = saveShare(db, {
          song: s,
          pos,
          lyrics: pickedLyrics,
          sender: "him",
          signer: "",
          ...(note ? { note: note.trim() } : {}),
        });
        emitUnaEvent("all");
        return textResult({ ok: true, shareId: ticket.id, title: s.title });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : "Failed to share song");
      }
    },
  );

  return server;
}

/* ───────── Dual Transport & Dual Auth Session Management ───────── */

type StreamableEntry = {
  authKind: AuthKind;
  server: McpServer;
  transport: WebStandardStreamableHTTPServerTransport;
  lastUsed: number;
};

type LegacySseEntry = {
  authKind: AuthKind;
  server: McpServer;
  transport: SSEServerTransport;
  lastUsed: number;
};

const SESSION_IDLE_MS = 2 * 3600 * 1000;
/** Per transport. Beyond this the least recently used session is closed. */
const MAX_SESSIONS = 64;
const streamableSessions = new Map<string, StreamableEntry>();
const legacySseSessions = new Map<string, LegacySseEntry>();

type AnyEntry = StreamableEntry | LegacySseEntry;

function dropSession(map: Map<string, AnyEntry>, id: string, s: AnyEntry): void {
  map.delete(id);
  void s.transport.close().catch(() => {});
  void s.server.close().catch(() => {});
}

export function pruneIdleMcpSessions(now = Date.now()): void {
  const cutoff = now - SESSION_IDLE_MS;
  for (const map of [streamableSessions, legacySseSessions] as Map<string, AnyEntry>[]) {
    for (const [id, s] of map) if (s.lastUsed < cutoff) dropSession(map, id, s);
  }
}

/** Makes room for one more session under the cap by closing the least recently used ones. */
function makeRoom(map: Map<string, AnyEntry>): void {
  while (map.size >= MAX_SESSIONS) {
    let oldest: [string, AnyEntry] | null = null;
    for (const e of map) if (!oldest || e[1].lastUsed < oldest[1].lastUsed) oldest = e;
    if (!oldest) return;
    dropSession(map, oldest[0], oldest[1]);
  }
}

/** Looks a session up, refusing (and closing) one that has been idle past the limit. */
function liveSession<T extends AnyEntry>(map: Map<string, T>, id: string, now = Date.now()): T | null {
  const s = map.get(id);
  if (!s) return null;
  if (s.lastUsed < now - SESSION_IDLE_MS) {
    dropSession(map as Map<string, AnyEntry>, id, s);
    return null;
  }
  return s;
}

export function mcpSessionCounts(): { streamable: number; sse: number } {
  return { streamable: streamableSessions.size, sse: legacySseSessions.size };
}

let pruneTimer: ReturnType<typeof setInterval> | null = null;

export async function closeMcpSessions(kind?: AuthKind): Promise<void> {
  const tasks: Promise<unknown>[] = [];
  for (const [id, s] of [...streamableSessions.entries()]) {
    if (!kind || s.authKind === kind) {
      streamableSessions.delete(id);
      tasks.push(s.transport.close().catch(() => {}), s.server.close().catch(() => {}));
    }
  }
  for (const [id, s] of [...legacySseSessions.entries()]) {
    if (!kind || s.authKind === kind) {
      legacySseSessions.delete(id);
      tasks.push(s.transport.close().catch(() => {}), s.server.close().catch(() => {}));
    }
  }
  await Promise.all(tasks);
}

function authenticateMcp(c: Context, pathSecret?: string): AuthKind | null {
  const db = getDb();
  if (pathSecret !== undefined) {
    return verifyMcpPathSecret(pathSecret, db) ? "path" : null;
  }
  const authHeader = c.req.header("authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (m && verifyMcpBearer(m[1], db)) {
    return "bearer";
  }
  return null;
}

/**
 * MCP Streamable HTTP requires rejecting requests whose Origin is not trusted (DNS rebinding).
 * Native clients and server-side connectors send no Origin and are allowed; browsers may come
 * only from this server's own PUBLIC_URL or an origin listed in MCP_ALLOWED_ORIGINS.
 */
export function isAllowedMcpOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  const allowed = new Set<string>();
  const add = (u: string) => {
    try {
      allowed.add(new URL(u.trim()).origin);
    } catch {
      // ignore malformed entries
    }
  };
  const publicUrl = getPublicUrl(getDb());
  if (publicUrl) add(publicUrl);
  for (const o of (process.env.MCP_ALLOWED_ORIGINS ?? "").split(",")) if (o.trim()) add(o);
  return allowed.has(origin.trim());
}

function forbiddenOrigin(c: Context) {
  return c.json(
    { jsonrpc: "2.0", error: { code: -32001, message: "Forbidden origin" }, id: null },
    403,
  );
}

function unauthorizedMcp(c: Context) {
  return c.json(
    {
      jsonrpc: "2.0",
      error: { code: -32001, message: "Unauthorized" },
      id: null,
    },
    401,
    { "WWW-Authenticate": "Bearer" },
  );
}

async function handleStreamableHttp(c: Context, pathSecret?: string): Promise<Response> {
  if (!isAllowedMcpOrigin(c.req.header("origin"))) return forbiddenOrigin(c);
  const authKind = authenticateMcp(c, pathSecret);
  if (!authKind) return unauthorizedMcp(c);

  pruneIdleMcpSessions();
  const sessionId = c.req.header("mcp-session-id");

  if (sessionId) {
    const existing = liveSession(streamableSessions, sessionId);
    if (!existing || existing.authKind !== authKind) {
      return Response.json(
        {
          jsonrpc: "2.0",
          error: { code: -32001, message: "Session not found" },
          id: null,
        },
        { status: 404 },
      );
    }
    existing.lastUsed = Date.now();
    return existing.transport.handleRequest(c.req.raw);
  }

  if (c.req.method !== "POST") {
    return Response.json(
      {
        jsonrpc: "2.0",
        error: { code: -32000, message: "Mcp-Session-Id header is required" },
        id: null,
      },
      { status: 400 },
    );
  }

  const server = createAudimusMcpServer();
  let transport!: WebStandardStreamableHTTPServerTransport;
  transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    onsessioninitialized: (sid) => {
      makeRoom(streamableSessions as Map<string, AnyEntry>);
      streamableSessions.set(sid, {
        authKind,
        server,
        transport,
        lastUsed: Date.now(),
      });
    },
    onsessionclosed: (sid) => {
      streamableSessions.delete(sid);
      void server.close().catch(() => {});
    },
  });

  await server.connect(transport);
  return transport.handleRequest(c.req.raw);
}

async function handleLegacySseConnect(
  c: Context<{ Bindings: HttpBindings }>,
  pathSecret?: string,
): Promise<Response> {
  if (!isAllowedMcpOrigin(c.req.header("origin"))) return forbiddenOrigin(c);
  const authKind = authenticateMcp(c, pathSecret);
  if (!authKind) return unauthorizedMcp(c);

  pruneIdleMcpSessions();
  const res = c.env?.outgoing;
  if (!res) {
    return c.json({ error: "Legacy SSE requires Node HTTP server bindings" }, 500);
  }

  // The endpoint event never carries the long-lived path secret: a path-secret session posts to
  // plain /messages and its random session id is the credential (it dies with the session, and
  // rotating the path secret closes every path session).
  const server = createAudimusMcpServer();
  const transport = new SSEServerTransport("/messages", res);
  const sid = transport.sessionId;

  makeRoom(legacySseSessions as Map<string, AnyEntry>);
  legacySseSessions.set(sid, {
    authKind,
    server,
    transport,
    lastUsed: Date.now(),
  });

  res.on("close", () => {
    legacySseSessions.delete(sid);
    void server.close().catch(() => {});
  });

  await server.connect(transport);
  return RESPONSE_ALREADY_SENT;
}

async function handleLegacySseMessage(
  c: Context<{ Bindings: HttpBindings }>,
  pathSecret?: string,
): Promise<Response> {
  if (!isAllowedMcpOrigin(c.req.header("origin"))) return forbiddenOrigin(c);
  // Bearer sessions must keep sending the header; a path-secret session is identified by its
  // session id alone (see handleLegacySseConnect). `/messages/<secret>` is still accepted.
  let authKind: AuthKind | null;
  if (pathSecret !== undefined || c.req.header("authorization")) {
    authKind = authenticateMcp(c, pathSecret);
    if (!authKind) return unauthorizedMcp(c);
  } else {
    authKind = "path";
  }

  const sessionId = c.req.query("sessionId") || "";
  const entry = liveSession(legacySseSessions, sessionId);
  if (!entry || entry.authKind !== authKind) {
    return c.json(
      { jsonrpc: "2.0", error: { code: -32001, message: "Session not found" }, id: null },
      404,
    );
  }
  entry.lastUsed = Date.now();

  let parsedBody: unknown;
  try {
    parsedBody = await c.req.json();
  } catch {
    return c.json(
      { jsonrpc: "2.0", error: { code: -32700, message: "Invalid JSON" }, id: null },
      400,
    );
  }

  await entry.transport.handlePostMessage(c.env.incoming, c.env.outgoing, parsedBody);
  return RESPONSE_ALREADY_SENT;
}

export function mountMcpRoutes(app: Hono<{ Bindings: HttpBindings }>): void {
  if (!pruneTimer) {
    pruneTimer = setInterval(() => pruneIdleMcpSessions(), 5 * 60_000);
    pruneTimer.unref();
  }

  // Streamable HTTP (Bearer header or URL path secret)
  app.all("/mcp", (c) => handleStreamableHttp(c));
  app.all("/mcp/:secret", (c) => handleStreamableHttp(c, c.req.param("secret")));

  // Legacy SSE + POST messages (Bearer header or URL path secret)
  app.get("/sse", (c) => handleLegacySseConnect(c));
  app.get("/sse/:secret", (c) => handleLegacySseConnect(c, c.req.param("secret")));
  app.post("/messages", (c) => handleLegacySseMessage(c));
  app.post("/messages/:secret", (c) => handleLegacySseMessage(c, c.req.param("secret")));
}

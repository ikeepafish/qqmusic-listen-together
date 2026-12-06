import { Hono } from "hono";
import { getDb } from "../../lib/db.ts";
import { safeRequest } from "../../lib/net.ts";
import { nowMs } from "../../lib/time.ts";
import { accountExpiry, parseAccount, saveAccount } from "../../lib/una-aure/account.ts";
import { act, clientSong } from "../../lib/una-aure/actions.ts";
import { readCover, writeCover } from "../../lib/una-aure/cover-cache.ts";
import { listeningTogether } from "../../lib/una-aure/ear.ts";
import { emitUnaEvent } from "../../lib/una-aure/events.ts";
import { lyricLines } from "../../lib/una-aure/lyric-lines.ts";
import { serve } from "../../lib/una-aure/media.ts";
import {
  albumSongs,
  detail,
  favAlbums,
  followSingerQQ,
  followedSingers,
  isFollowingSinger,
  koreaChart,
  likeQQ,
  lyrics as qqLyrics,
  playlist,
  playlists,
  recentPlayQQ,
  recommend,
  rpc,
  searchByKind,
  singerAlbums,
  singerDetail,
  singerSongs,
  song,
  type SearchKind,
} from "../../lib/una-aure/qq.ts";
import { parseDeliverAt, scheduleSealed } from "../../lib/una-aure/sealed.ts";
import {
  cleanShareLyrics,
  deleteSealed,
  editSealed,
  home,
  listeningStats,
  listPlayerShares,
  listRecent,
  live,
  mergeRecent,
  readPlayer,
  saveShare,
  songMarks,
  webStart,
} from "../../lib/una-aure/store.ts";
import type { StatsGroup, StatsRange } from "../../lib/una-aure/types.ts";

export const unaAureRoutes = new Hono();

const NO_STORE = { "Cache-Control": "no-store" };

function jsonOk(data: unknown, headers: Record<string, string> = {}) {
  return Response.json(data, { status: 200, headers });
}

function jsonError(message: string, status = 400, code = "error") {
  return Response.json({ error: { code, message } }, { status });
}

function liveNow(db: ReturnType<typeof getDb>) {
  return live(db, accountExpiry(db), listeningTogether(db, readPlayer(db)));
}

unaAureRoutes.get("/", async (c) => {
  const q = new URL(c.req.url).searchParams;
  const op = q.get("op");

  if (op === "cover") {
    try {
      const mid = q.get("id");
      const singer = q.get("type") === "singer";
      const small = q.get("size") === "s";
      const type = singer
        ? small
          ? "T001R150x150M000"
          : "T001R300x300M000"
        : small
          ? "T002R150x150M000"
          : "T002R500x500M000";
      if (!mid || !/^[A-Za-z0-9]{4,32}$/.test(mid)) return jsonError("bad_input", 400, "bad_input");
      const headers = {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, max-age=2592000, immutable",
      };
      const hit = await readCover(type, mid).catch(() => null);
      if (hit) return new Response(hit as Uint8Array<ArrayBuffer>, { headers });
      const r = await safeRequest(`https://y.gtimg.cn/music/photo_new/${type}${mid}.jpg`, {
        credentialed: false,
        maxBytes: 4_000_000,
      });
      if (r.status !== 200 || r.bytes[0] !== 255 || r.bytes[1] !== 216) {
        return jsonError("cover_missing", 404, "cover_missing");
      }
      const bytes = new Uint8Array(r.bytes);
      void writeCover(type, mid, bytes).catch(() => {});
      return new Response(bytes, { headers });
    } catch {
      return jsonError("cover_missing", 502, "cover_missing");
    }
  }

  const db = getDb();
  try {
    if (op === "audio") return await serve(q.get("mid") || "", c.req.header("range") ?? null);
    if (op === "search") {
      const kind = (q.get("kind") || "song") as SearchKind;
      const valid: SearchKind = ["song", "singer", "album", "playlist"].includes(kind)
        ? kind
        : "song";
      return jsonOk(await searchByKind(q.get("q") || "", valid), NO_STORE);
    }
    if (op === "daily") return jsonOk(await recommend(), NO_STORE);
    if (op === "lists") return jsonOk(await playlists(), NO_STORE);
    if (op === "fav-albums") return jsonOk(await favAlbums(), NO_STORE);
    if (op === "marks") {
      return jsonOk(songMarks(db, (q.get("mids") || "").split(",").slice(0, 100)), NO_STORE);
    }
    if (op === "list") {
      return jsonOk(
        await playlist(q.get("id") || "liked", Math.max(0, Number(q.get("offset")) || 0)),
        NO_STORE,
      );
    }
    if (op === "korea") return jsonOk(await koreaChart(), NO_STORE);
    if (op === "singers") {
      const from = Math.max(0, Number(q.get("from")) || 0);
      const size = Math.min(100, Math.max(10, Number(q.get("size")) || 50));
      return jsonOk(await followedSingers(from, size), NO_STORE);
    }
    if (op === "recent") {
      const local = listRecent(db, 100);
      const qqList = await recentPlayQQ().catch(() => []);
      return jsonOk(mergeRecent(local, qqList, 100), NO_STORE);
    }
    if (op === "singer-songs") {
      const res = await singerSongs(
        q.get("mid") || "",
        q.get("order") === "new" ? "new" : "hot",
        0,
        50,
      );
      return jsonOk({ songs: res.songs, totalSongs: res.total }, NO_STORE);
    }
    if (op === "singer") {
      const mid = q.get("mid") || "";
      const order = q.get("order") === "new" ? "new" : "hot";
      const [info, songsRes, albumsRes, following] = await Promise.allSettled([
        singerDetail(mid),
        singerSongs(mid, order, 0, 50),
        singerAlbums(mid, 0, 30),
        isFollowingSinger(mid),
      ]);
      if (info.status === "rejected" && songsRes.status === "rejected") throw info.reason;
      return jsonOk(
        {
          info: info.status === "fulfilled" ? info.value : null,
          songs: songsRes.status === "fulfilled" ? songsRes.value.songs : [],
          totalSongs: songsRes.status === "fulfilled" ? songsRes.value.total : 0,
          albums: albumsRes.status === "fulfilled" ? albumsRes.value.albums : [],
          following: following.status === "fulfilled" ? following.value : false,
        },
        NO_STORE,
      );
    }
    if (op === "album") {
      return jsonOk(await albumSongs(q.get("mid") || ""), NO_STORE);
    }
    if (op === "stats") {
      const r = q.get("range");
      const g = q.get("group");
      const range: StatsRange = r === "week" || r === "year" ? r : "month";
      const group: StatsGroup = g === "song" || g === "album" ? g : "artist";
      return jsonOk(listeningStats(db, range, group), NO_STORE);
    }
    if (op === "home") return jsonOk(home(db), NO_STORE);
    if (op === "sealed") return jsonOk(listPlayerShares(db), NO_STORE);

    webStart(db);
    const state = liveNow(db);
    if (op === "live") {
      return jsonOk(q.get("v") === state.v ? { same: true, v: state.v } : state, NO_STORE);
    }
    return jsonOk({ ...state, ...home(db) }, NO_STORE);
  } catch {
    return jsonError("QQ 音乐暂时无法提供这项内容", 502);
  }
});

unaAureRoutes.post("/", async (c) => {
  let data: Record<string, unknown> | null = null;
  try {
    data = (await c.req.json()) as Record<string, unknown>;
  } catch {
    data = null;
  }
  if (!data || typeof data !== "object") return jsonError("bad_input", 400, "bad_input");
  const db = getDb();

  if (data.action === "import") {
    let next: ReturnType<typeof parseAccount>;
    try {
      next = parseAccount(data.rows);
    } catch {
      return jsonError("登录文件无效，请重新导出 QQ 音乐登录态", 400);
    }
    if (next.expires <= nowMs()) return jsonError("QQ 音乐登录态已过期，请重新导出", 400);
    try {
      const sample = await rpc<{ track_info?: { mid?: string } }>(
        "music.pf_song_detail_svr",
        "get_song_detail_yqq",
        { song_mid: "0039MnYb0qxYhV" },
        next.fields,
      );
      if (!sample?.track_info?.mid) {
        return jsonError("QQ 音乐未返回歌曲详情，请稍后重试", 502);
      }
    } catch {
      return jsonError("无法用这份登录态验证 QQ 音乐，请检查网页是否仍已登录，或稍后重试", 502);
    }
    try {
      saveAccount(next, undefined, db);
      emitUnaEvent("live");
    } catch {
      return jsonError("QQ 音乐登录态验证通过，但服务器保存失败", 500);
    }
    return jsonOk({ ok: true });
  }

  if (data.action === "share") {
    try {
      const p = readPlayer(db);
      const cur = p.queue[p.index];
      const mid = String(data.mid || cur?.song.mid || "");
      if (!/^[A-Za-z0-9]{4,32}$/.test(mid)) return jsonError("缺少歌曲编号", 400);
      const given = clientSong(data.song);
      const s =
        cur && cur.song.mid === mid
          ? cur.song
          : given && given.mid === mid && given.seconds > 0
            ? given
            : song(await detail(mid));
      const pos = Number.isFinite(Number(data.pos)) ? Number(data.pos) : 0;
      const signer = "";
      const lyrics = cleanShareLyrics(data.lyrics);
      const note = typeof data.note === "string" ? data.note.trim() : "";
      const inQueue = p.queue.find((e) => e.song.mid === mid && e.lyrics.length > 0);
      const lines = inQueue
        ? inQueue.lyrics
        : await qqLyrics(mid, s.id > 0 ? s.id : undefined).catch(() => []);
      const words = lyricLines(lines, s.title, s.artist)
        .map((l) => l.text.trim())
        .join("\n");
      if (data.deliverAt !== undefined && data.deliverAt !== null && data.deliverAt !== "") {
        const deliverAt = parseDeliverAt(data.deliverAt);
        if (deliverAt === null) return jsonError("寄出时间要在现在之后", 400);
        const ticket = saveShare(db, {
          song: s,
          pos,
          lyrics,
          sender: "her",
          signer,
          deliverAt,
          note,
          words,
        });
        scheduleSealed(db, ticket.id, deliverAt);
        emitUnaEvent("home");
        return jsonOk({ ok: true, shareId: ticket.id, scheduled: true });
      }
      const ticket = saveShare(db, {
        song: s,
        pos,
        lyrics,
        sender: "her",
        signer,
        note,
        words,
      });
      emitUnaEvent("all");
      return jsonOk({ ok: true, shareId: ticket.id, songTitle: s.title });
    } catch {
      return jsonError("分享未完成，请重试", 400);
    }
  }

  if (data.action === "sealed-edit") {
    const id = Number(data.id);
    const deliverAt = parseDeliverAt(data.deliverAt);
    if (!Number.isSafeInteger(id) || deliverAt === null) {
      return jsonError("寄出时间要在现在之后", 400);
    }
    const r = editSealed(db, id, {
      deliverAt,
      signer: "",
      note: typeof data.note === "string" ? data.note.trim() : "",
    });
    if (!r.ok) {
      return Response.json(
        { error: { code: "sealed_" + r.status, message: "这张已经寄出了" } },
        { status: 409 },
      );
    }
    scheduleSealed(db, id, deliverAt);
    emitUnaEvent("home");
    return jsonOk({ ok: true, ticket: r.ticket });
  }

  if (data.action === "sealed-delete") {
    const id = Number(data.id);
    if (!Number.isSafeInteger(id)) return jsonError("bad_input", 400, "bad_input");
    const r = deleteSealed(db, id);
    if (!r.ok) {
      return Response.json(
        { error: { code: "sealed_" + r.status, message: "这张已经寄出了" } },
        { status: 409 },
      );
    }
    emitUnaEvent("home");
    return jsonOk({ ok: true });
  }

  try {
    if (data.action === "follow-singer") {
      const singerMid = typeof data.mid === "string" ? data.mid : "";
      if (!/^[A-Za-z0-9]{4,32}$/.test(singerMid) || typeof data.on !== "boolean") {
        return jsonError("歌手编号有误", 400);
      }
      try {
        await followSingerQQ(singerMid, data.on);
        return jsonOk({ ok: true });
      } catch (err) {
        const reason = err instanceof Error ? err.message : "";
        const message = [
          "请上传 QQ 音乐登录态",
          "歌手编号有误",
          "QQ 音乐连接失败",
          "QQ 音乐暂未接受这次请求",
          "QQ 音乐未确认关注操作",
          "QQ 音乐拒绝关注操作，请更新登录态后重试",
        ].includes(reason)
          ? reason
          : "QQ 关注请求出错";
        console.warn("[audimus] QQ 关注歌手失败", {
          operation: data.on ? "follow" : "unfollow",
          reason: message,
        });
        return jsonError(message, 400);
      }
    }

    if (data.action === "like") {
      const p = readPlayer(db);
      const e = p.queue[p.index];
      const given = clientSong(data.song);
      const targetSong = given ?? (e && (!data.key || e.key === data.key) ? e.song : null);
      if (!targetSong || typeof data.on !== "boolean") return jsonError("歌曲已切换", 409);
      try {
        await likeQQ(targetSong, data.on);
        return jsonOk({ ok: true });
      } catch (err) {
        const reason = err instanceof Error ? err.message : "";
        const message = [
          "请上传 QQ 音乐登录态",
          "缺少歌曲数字编号",
          "歌曲编号有误",
          "没有找到这首歌",
          "QQ 音乐连接失败",
          "QQ 音乐暂未接受这次请求",
          "QQ 音乐未确认收藏操作",
          "QQ 音乐拒绝收藏，请更新登录态后重试",
        ].includes(reason)
          ? reason
          : "QQ 收藏请求出错";
        console.warn("[audimus] QQ 红心失败", {
          operation: data.on ? "add" : "remove",
          reason: message,
        });
        return jsonError(message, 400);
      }
    }

    const r = await act(db, String(data.action), data, "她");
    return jsonOk({ ok: true, dup: r.dup, live: liveNow(db) });
  } catch (err) {
    const msg =
      err instanceof Error && /队列已满|歌曲编号有误|列表是空的/.test(err.message)
        ? err.message
        : "操作未完成，请检查登录状态或重试";
    return jsonError(msg, 400);
  }
});

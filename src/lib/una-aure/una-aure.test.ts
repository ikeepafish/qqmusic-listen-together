import assert from "node:assert/strict";
import test from "node:test";
import * as qmSign from "@jixun/qmweb-sign";
import { openDatabase } from "../db.ts";
import type { SafeStream, SafeStreamOptions } from "../net.ts";
import { act } from "./actions.ts";
import { enqueueSongEar, parseEarJson, setAutoEarEnabled } from "./ear.ts";
import { _setMediaDepsForTest, serve } from "./media.ts";
import { noteTimes } from "./note-lines.ts";
import { applyOp, emptyPlayer, shuffleNext, type PlayerOp } from "./player-logic.ts";
import {
  _resetDailyCacheForTest,
  _resetQqCacheForTest,
  _setRpcForTest,
  beijingDay,
  favAlbumOf,
  followSingerQQ,
  likeQQ,
  parseLrcWithTrans,
  playlists,
  recommend,
  reportRecentPlayQQ,
  searchByKind,
  song as songOf,
  writeQQPlaylist,
  writeSongType,
} from "./qq.ts";
import { parseDeliverAt } from "./sealed.ts";
import { analyzePcm } from "./signal.ts";
import {
  add,
  addNote,
  applyPlayerOp,
  claimSealed,
  clearQueue,
  control,
  countSealed,
  deleteSealed,
  earBasis,
  earLineAt,
  editSealed,
  fitEarTimeline,
  home,
  insertNextUp,
  keepHisSong,
  listeningStats,
  listHisHeard,
  listHisKeep,
  listHisListened,
  listNotes,
  listOurs,
  listPlayerShares,
  listRecent,
  listSealed,
  listSharesForHim,
  live,
  markSealedDelivered,
  mergeRecent,
  readPlayer,
  recordHisListen,
  recordPlayProgress,
  recordPlayStart,
  releaseSealed,
  removeFromQueue,
  reorderQueue,
  saveShare,
  setDisplayNames,
  SHARE_CLAIM_STALE,
  songMarks,
  unkeepHisSong,
} from "./store.ts";
import type { Entry, Player, Song } from "./types.ts";

const decodeAG1Request = (qmSign as unknown as { decodeAG1Request: (b64: string) => Promise<string> })
  .decodeAG1Request;

const SONG_A: Song = {
  mid: "001AAA",
  id: 1,
  title: "Paper Moon",
  artist: "Demo Singer",
  album: "ALB1",
  albumName: "Moon",
  singerMid: "S1",
  seconds: 200,
};
const SONG_B: Song = {
  mid: "002BBB",
  id: 2,
  title: "Night Swim",
  artist: "Demo Singer",
  album: "ALB2",
  albumName: "Swim",
  singerMid: "S1",
  seconds: 180,
};

const mkSong = (n: number, extra: Partial<Song> = {}): Song => ({
  mid: `00${n}MID${n}`,
  id: n,
  title: `Track ${n}`,
  artist: "Demo Singer",
  album: `ALB${n}`,
  seconds: 200,
  ...extra,
});
const mkEntry = (n: number, key = `k${n}`, by: "她" | "他" = "她"): Entry => ({
  key,
  song: mkSong(n),
  lyrics: [],
  by,
});
const mids = (p: Player) => p.queue.map((e) => e.song.mid);

function runOps(ops: PlayerOp[], start = emptyPlayer()): Player {
  let p = start;
  for (const op of ops) p = applyOp(p, op, () => 0.5).player;
  return p;
}

/* ───────── LRC, Signal, Ear & Store Core ───────── */

test("parseLrcWithTrans merges translated lines, strips copyright boilerplate, and normalizes NBSP", () => {
  const lrc = "[00:10.00]Hold the light\n[00:15.50]Under the paper moon";
  const trans = "[00:10.02]握住那道光\n[00:15.50]//";
  const lines = parseLrcWithTrans(lrc, trans);
  assert.equal(lines.length, 2);
  assert.equal(lines[0]!.trans, "握住那道光");
  assert.equal(lines[1]!.trans, undefined);

  const lrc2 = "[00:00.00]Swan - Demo Group\n[00:00.77]이건 내 작은 고백";
  const trans2 = "[00:00.00]QQ音乐享有本翻译作品的著作权\n[00:00.77]这是我\u00a0小小的告白";
  const lines2 = parseLrcWithTrans(lrc2, trans2);
  assert.equal(lines2[0]!.trans, undefined);
  assert.equal(lines2[1]!.trans, "这是我 小小的告白");
});

test("analyzePcm produces BPM, key, frequency bands, segments, and brief summary", () => {
  const sr = 22050;
  const dur = 36;
  const pcm = new Float32Array(sr * dur);
  for (let i = 0; i < pcm.length; i++) {
    const t = i / sr;
    const beat = Math.floor(t * 2) % 2 === 0 ? 1 : 0.25;
    pcm[i] = Math.sin(2 * Math.PI * 440 * t) * 0.4 * beat;
  }
  const sig = analyzePcm(pcm);
  assert.equal(sig.duration, dur);
  assert.ok(sig.bpm >= 60 && sig.bpm <= 180);
  assert.equal(sig.bands.low + sig.bands.mid + sig.bands.high, 100);
  assert.ok(sig.segments.length >= 3);
  assert.ok(sig.brief.length > 0);
});

test("parseEarJson, earLineAt, earBasis, and fitEarTimeline format audio perception accurately", () => {
  const parsed = parseEarJson(
    '{"summary":"整体轻柔通透","segments":[{"start":0,"end":40,"text":"前奏钢琴很轻"},{"start":40,"end":120,"text":"副歌人声推起来"}]}',
  );
  assert.ok(parsed);
  assert.equal(parsed.segments.length, 2);
  const text = earLineAt(
    {
      mid: "001AAA",
      title: "Paper Moon",
      artist: "Demo Singer",
      status: "done",
      signal: "",
      segments: parsed.segments,
      summary: parsed.summary,
      model: "gemini-2.5-flash",
      error: "",
      updatedAt: 1,
    },
    55,
  );
  assert.equal(text, "副歌人声推起来");

  const ear = (signal: string) => ({
    mid: "001AAA",
    title: "x",
    artist: "",
    status: "done" as const,
    signal,
    segments: [],
    summary: "",
    model: "",
    error: "",
    updatedAt: 1,
  });
  const sig = (energy: number, density: number, extra: Record<string, unknown> = {}) =>
    JSON.stringify({ key: "C# 小调", bpm: 86, onsetDensity: density, energyCurve: [energy, energy], ...extra });
  assert.equal(earBasis(ear(sig(0.83, 3.3))), "C#小调 86BPM 饱满");
  assert.equal(earBasis(ear(sig(0.46, 2.1))), "C#小调 86BPM 安静");
  assert.equal(earBasis(ear(sig(0.62, 2.8))), "C#小调 86BPM 明快");
  assert.equal(earBasis(ear(sig(0.62, 2.2))), "C#小调 86BPM 舒缓");
  assert.equal(earBasis(ear("")), "");

  const segs = [
    { start: 0, end: 60, text: "a" },
    { start: 60, end: 150, text: "b" },
    { start: 150, end: 240, text: "c" },
  ];
  const fit = fitEarTimeline(segs, 155);
  assert.equal(fit.at(-1)!.end, 155);
  assert.equal(fit[1]!.start, Math.round((60 * 155) / 240));
});

test("store handles notes, Echoes with configurable DisplayNames, AI shelves, stats, and autoEar", () => {
  const db = openDatabase(":memory:");
  try {
    setDisplayNames(db, { userName: "阿青", aiName: "Milo" });
    add(db, { key: "k1", song: SONG_A, by: "他", lyrics: [{ at: 10, text: "line 1" }] }, true);
    add(db, { key: "k2", song: SONG_B, by: "她", lyrics: [] }, false);
    control(db, "mode", "k1", undefined, "single");
    assert.equal(readPlayer(db).mode, "single");
    reorderQueue(db, 0, 1);
    assert.equal(readPlayer(db).index, 1);

    addNote(db, SONG_A, 10, 12, "她", "这里好好听", 1000);
    addNote(db, SONG_A, 10, 14, "他", "鼓点在这里收住了", 2000);
    saveShare(db, { song: SONG_A, pos: 72, lyrics: [{ text: "Hold the light" }], sender: "her", signer: "", at: 3000 });

    const ours = listOurs(db);
    const oursA = ours.find((o) => o.song.mid === SONG_A.mid);
    assert.ok(oursA);
    assert.deepEqual(oursA.tags, ["阿青的留言", "Milo的留言", "阿青的分享", "Milo点的"]);

    assert.equal(listHisListened(db).length, 0);
    recordHisListen(db, SONG_B, true, 4000);
    assert.deepEqual(listHisListened(db).map((s) => s.mid), [SONG_B.mid]);

    keepHisSong(db, SONG_A, 1000);
    keepHisSong(db, SONG_B, 2000);
    assert.deepEqual(listHisKeep(db).map((s) => s.mid), [SONG_B.mid, SONG_A.mid]);
    assert.equal(unkeepHisSong(db, SONG_B.mid), true);
    assert.deepEqual(listHisKeep(db).map((s) => s.mid), [SONG_A.mid]);

    recordPlayStart(db, SONG_B, "她", 10_000);
    recordPlayProgress(db, SONG_B.mid, 20_000);
    assert.ok(listRecent(db).length >= 2);
    const stats = listeningStats(db, "month", "artist", 30_000);
    assert.ok(stats.songs >= 2);

    setAutoEarEnabled(db, false);
    assert.equal(enqueueSongEar(db, SONG_A, "play", 5000).queued, false);
    assert.equal(enqueueSongEar(db, SONG_B, "listen", 5000).queued, true);
    setAutoEarEnabled(db, true);
    assert.equal(enqueueSongEar(db, SONG_A, "play", 6000).queued, true);
  } finally {
    db.close();
  }
});

test("multi-line lyric notes, mergeRecent, songMarks, listHisHeard, and listSharesForHim", () => {
  const db = openDatabase(":memory:");
  try {
    const lines = [
      { i: 9, at: 74, text: "Say it once and I will stay" },
      { i: 3, at: 31, text: "Paper moons" },
      { i: 4, at: 36, text: "Porch light" },
      { i: 5, at: 41, text: "Count the cars" },
    ];
    const n = addNote(db, SONG_A, 74, 80, "她", "跳着挑的", 1000, lines);
    assert.deepEqual(listNotes(db, SONG_A.mid).find((x) => x.id === n.id)?.lines?.map((l) => l.i), [3, 4, 5, 9]);
    assert.equal(noteTimes([...lines].sort((a, b) => a.i - b.i)), "0:31–0:41 · 1:14");

    saveShare(db, { song: SONG_A, pos: 42, lyrics: [{ text: "第一句" }], sender: "her", signer: "", at: 1000, note: "听这个" });
    saveShare(db, { song: SONG_B, pos: 0, lyrics: [], sender: "him", signer: "", at: 2000 });
    saveShare(db, { song: mkSong(3), pos: 0, lyrics: [], sender: "her", signer: "", at: 3000, deliverAt: 9_999_999 });
    assert.deepEqual(listSharesForHim(db).map((t) => t.song.mid), [SONG_B.mid, SONG_A.mid]);
    assert.equal(listPlayerShares(db).length, 3);

    recordHisListen(db, SONG_A, true, 3000);
    db.prepare(
      "INSERT INTO una_ear(mid, title, artist, status, signal, segments, summary, model, error, updated_at) VALUES('001AAA','Paper Moon','Demo Singer','done','{}','[]','温柔','x','',1)",
    ).run();
    assert.deepEqual(listHisHeard(db).map((h) => [h.song.mid, h.at, h.summary]), [[SONG_A.mid, 3000, "温柔"]]);

    const marks = songMarks(db, [SONG_A.mid, SONG_B.mid, "bad!"]);
    assert.deepEqual(Object.keys(marks).sort(), [SONG_A.mid, SONG_B.mid].sort());
    assert.equal(marks[SONG_A.mid]!.notes.length, 1);

    const merged = mergeRecent(
      [{ song: SONG_A, by: "她", at: 1000, listened: 60 }],
      [
        { song: SONG_A, at: 5000 },
        { song: SONG_B, at: 3000 },
      ],
    );
    assert.deepEqual(merged.map((x) => x.song.mid), [SONG_A.mid, SONG_B.mid]);
    assert.equal(merged[0]!.at, 5000);
  } finally {
    db.close();
  }
});

/* ───────── Player Pure State Machine & Sync Parity ───────── */

test("applyOp handles pick, deduplication, next-up, clear, shuffle, and matches server applyPlayerOp", () => {
  const p = runOps([
    { t: "pick", entry: mkEntry(1) },
    { t: "queue", entry: mkEntry(2) },
    { t: "queue", entry: mkEntry(3) },
    { t: "pick", entry: mkEntry(4) },
  ]);
  assert.deepEqual(mids(p), [mkSong(1).mid, mkSong(4).mid, mkSong(2).mid, mkSong(3).mid]);
  assert.equal(p.index, 1);

  const dupQueue = applyOp(emptyPlayer(), { t: "queue", entry: mkEntry(1) });
  assert.equal(applyOp(dupQueue.player, { t: "queue", entry: mkEntry(1, "other") }).dup, true);

  const db = openDatabase(":memory:");
  try {
    const ops: PlayerOp[] = [
      { t: "pick", entry: mkEntry(1) },
      { t: "queue", entry: mkEntry(2) },
      { t: "next-up", entry: mkEntry(3) },
      { t: "mode", mode: "shuffle" },
      { t: "seek", key: "k1", pos: 90 },
      { t: "reorder", from: 2, to: 0 },
      { t: "step", dir: "next", key: "k1", to: shuffleNext(1, 3, () => 0.99) },
    ];
    let local = emptyPlayer();
    for (const op of ops) {
      local = applyOp(local, op, () => 0.5).player;
      applyPlayerOp(db, op, () => 0.5);
    }
    const server = readPlayer(db);
    assert.deepEqual(mids(server), mids(local));
    assert.equal(server.index, local.index);
    assert.equal(server.serial, local.serial);
    assert.equal(server.mode, local.mode);

    // Clear (AI vs user) & insertNextUp & removeFromQueue
    clearQueue(db);
    assert.equal(readPlayer(db).queue.length, 1);
    const curMid = readPlayer(db).queue[0]!.song.mid;
    insertNextUp(db, mkEntry(5));
    assert.deepEqual(mids(readPlayer(db)), [curMid, mkSong(5).mid]);
    removeFromQueue(db, { index: 0 });
    assert.deepEqual(mids(readPlayer(db)), [mkSong(5).mid]);

    // live().v ignores mere progress ticks
    const v1 = live(db, 0).v;
    applyPlayerOp(db, { t: "progress", key: readPlayer(db).queue[0]!.key, pos: 22 });
    assert.equal(live(db, 0).v, v1);
  } finally {
    db.close();
  }
});

/* ───────── QQ Music Signing, Caching, Like, Follow & Recent Sync ───────── */

test("signed QQ write channel uses @jixun/qmweb-sign zzc + AG-1 and redacts secrets on failure", async () => {
  const fields = { uin: "10001", qm_keyst: "test-secret-never-log" };
  const param = { dirId: 201, v_songInfo: [{ songId: 97773, songType: 0 }] };

  for (const method of ["AddSonglist", "DelSonglist"] as const) {
    const result = await writeQQPlaylist(method, param, fields, async (url, options) => {
      assert.equal(new URL(url).origin, "https://u6.y.qq.com");
      assert.equal(new URL(url).searchParams.get("encoding"), "ag-1");
      assert.match(String(new URL(url).searchParams.get("sign")), /^zzc[0-9a-z]+$/);
      assert.equal(options.credentialed, true);
      assert.equal(options.maxRedirects, 0);
      const payload = JSON.parse(await decodeAG1Request(String(options.body)));
      assert.deepEqual(payload.req_1, { module: "music.musicasset.PlaylistDetailWrite", method, param });
      assert.equal(payload.comm.uin, 10001);
      assert.equal(payload.comm.authst, undefined);
      const bytes = Buffer.from(JSON.stringify({ code: 0, req_1: { code: 0, data: { retCode: 0 } } }));
      return { status: 200, headers: {}, url: String(url), text: bytes.toString(), bytes };
    });
    assert.equal(result.retCode, 0);
  }

  await reportRecentPlayQQ(mkSong(8, { id: 645923814 }), 1796498228_999, fields, async (url, options) => {
    const payload = JSON.parse(await decodeAG1Request(String(options.body)));
    assert.deepEqual(payload.req_1, {
      module: "music.musicasset.PlayRecentlyWrite",
      method: "ReportPlayRecentlyInfo",
      param: { data: [{ id: "645923814", lastTime: 1796498228, listenCnt: 1, type: 2 }] },
    });
    const bytes = Buffer.from(JSON.stringify({ code: 0, req_1: { code: 0, data: { ret: 0 } } }));
    return { status: 200, headers: {}, url: String(url), text: bytes.toString(), bytes };
  });

  await followSingerQQ("003NFQT00GsM0x", true, fields, async (url, options) => {
    const payload = JSON.parse(await decodeAG1Request(String(options.body)));
    assert.equal(payload.req_1.method, "cgi_concern_user_v2");
    const bytes = Buffer.from(JSON.stringify({ code: 0, req_1: { code: 0, data: { code: 0 } } }));
    return { status: 200, headers: {}, url: String(url), text: bytes.toString(), bytes };
  });

  const warnings: unknown[][] = [];
  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args);
  };
  try {
    await assert.rejects(
      writeQQPlaylist("AddSonglist", param, fields, async (url) => {
        const bytes = Buffer.from(JSON.stringify({ code: 0, req_1: { code: 80105, data: { retCode: 0 } } }));
        return { status: 200, headers: {}, url: String(url), text: bytes.toString(), bytes };
      }),
      /更新登录态/,
    );
    assert.ok(!JSON.stringify(warnings).includes("test-secret"));
    assert.ok(!JSON.stringify(warnings).includes("10001"));
  } finally {
    console.warn = origWarn;
  }
});

test("recommend daily cache, playlists merge, writeSongType, chorus parsing, favAlbumOf, and recent sync", async () => {
  assert.deepEqual([0, 1, 5, 111, 112, 113, 13, 2, undefined, "x"].map(writeSongType), [
    0, 0, 5, 111, 112, 113, 1, 1, 0, 0,
  ]);
  const raw = { mid: "0039MnYb0qxYhV", id: 97773, name: "Sunny", interval: 269, singer: [{ name: "Artist" }], album: { mid: "a" } };
  assert.equal(songOf({ ...raw, file: { try_begin: 84346 } }).chorus, 84.3);
  assert.equal(songOf({ ...raw, file: { try_begin: 0 } }).chorus, undefined);
  assert.equal(favAlbumOf({ albummid: "000MkMni19ClKG", albumname: "Love &amp; Peace", singername: "Demo" })?.name, "Love & Peace");

  _resetDailyCacheForTest();
  let feedCalls = 0;
  const day1 = Date.parse("2026-12-05T15:00:00+08:00");
  const day2 = Date.parse("2026-12-06T00:01:00+08:00");
  assert.equal(beijingDay(day1), "2026-12-05");
  await recommend({
    now: day1,
    fetchFeedId: async () => {
      feedCalls++;
      return "d1";
    },
    fetchPlaylist: async () => [SONG_A],
  });
  await recommend({
    now: day1 + 3600_000,
    fetchFeedId: async () => {
      feedCalls++;
      return "d1";
    },
    fetchPlaylist: async () => [SONG_B],
  });
  assert.equal(feedCalls, 1);
  const s3 = await recommend({
    now: day2,
    fetchFeedId: async () => {
      feedCalls++;
      return "d2";
    },
    fetchPlaylist: async () => [SONG_B],
  });
  assert.deepEqual(s3, [SONG_B]);
  _resetDailyCacheForTest();

  const pl = await playlists({
    fetchOwn: async () => [
      { dirId: 201, dirName: "我喜欢", tid: 1001, songNum: 10, picUrl: "" },
      { dirId: 2, dirName: "夜听", tid: 1003, songNum: 12, picUrl: "" },
    ],
    fetchFav: async () => [{ id: "2001", title: "收藏歌单A", dir: 0, count: 5, cover: "https://y.gtimg.cn/a.jpg", kind: "fav" }],
    fetchFirstAlbum: async () => "002albXYZ",
  });
  assert.equal(pl.length, 2);
  assert.equal(pl[0]!.cover, "/api/una-aure?op=cover&size=s&id=002albXYZ");

  const db = openDatabase(":memory:");
  const reported: string[] = [];
  _setRpcForTest(async (_mod, method, param) => {
    if (method === "get_song_detail_yqq") {
      const mid = (param as { song_mid: string }).song_mid;
      return { track_info: { mid, id: 101, name: mid, interval: 200, type: 1 } };
    }
    if (method === "AddSonglist") return { retCode: 0 };
    if (method === "DoSearchForQQMusicDesktop") {
      return { body: { singer: { list: [{ singerMID: "004Bjyj52RTYOj", singerName: "Demo Singer" }] } } };
    }
    if (method === "ReportPlayRecentlyInfo") {
      reported.push((param as { data: { id: string }[] }).data[0]!.id);
      return { ret: 0 };
    }
    return {};
  });
  try {
    await likeQQ(mkSong(1, { id: 0 }), true);
    const sr = await searchByKind("Demo", "singer");
    assert.equal(sr.singers?.[0]?.mid, "004Bjyj52RTYOj");

    await act(db, "pick", { mid: "001MID1", key: "key-0001", song: mkSong(1, { id: 101 }) }, "她");
    await act(db, "progress", { key: "key-0001", pos: 5 }, "她");
    await act(db, "progress", { key: "key-0001", pos: 10 }, "她");
    await new Promise((r) => setTimeout(r, 15));
    assert.deepEqual(reported, ["101"]);
  } finally {
    _setRpcForTest();
    _resetQqCacheForTest();
    db.close();
  }
});

/* ───────── Scheduled Shares (Sealed) & Progressive Media Streaming ───────── */

test("scheduled shares stay hidden before delivery, support edit/delete/stale-reclaim, and enter Echoes on delivery", () => {
  const NOW = Date.UTC(2026, 11, 5, 4, 0);
  assert.equal(parseDeliverAt("2026-12-24T00:00", NOW), Date.UTC(2026, 11, 23, 16, 0));
  assert.equal(parseDeliverAt("2026-12-05T12:00", NOW), null);

  const db = openDatabase(":memory:");
  try {
    const t = saveShare(db, {
      song: mkSong(1),
      pos: 0,
      lyrics: [],
      sender: "her",
      signer: "",
      deliverAt: NOW + 60_000,
      note: "旧附言",
    });
    assert.equal(countSealed(db), 1);
    assert.equal(listSealed(db).length, 1);
    assert.equal(listOurs(db).length, 0);

    const edited = editSealed(db, t.id, { deliverAt: NOW + 120_000, signer: "", note: "新附言" });
    assert.ok(edited.ok);
    assert.equal(claimSealed(db, t.id, NOW + 60_000), null);
    const claimed = claimSealed(db, t.id, NOW + 120_000);
    assert.equal(claimed?.note, "新附言");
    assert.equal(claimSealed(db, t.id, NOW + 120_000), null);
    assert.deepEqual(deleteSealed(db, t.id), { ok: false, status: "sending" });

    // Stale claim recovery & delivery
    assert.ok(claimSealed(db, t.id, NOW + 120_000 + SHARE_CLAIM_STALE + 1));
    releaseSealed(db, t.id);
    assert.ok(claimSealed(db, t.id, NOW + 120_000 + SHARE_CLAIM_STALE + 2));
    markSealedDelivered(db, t.id, NOW + 120_000 + SHARE_CLAIM_STALE + 3);
    assert.equal(listOurs(db).find((o) => o.song.mid === mkSong(1).mid)?.tags.includes("我的分享"), true);
    assert.equal(home(db).sealed, 1);
  } finally {
    db.close();
  }
});

const AUDIO = Buffer.from(Array.from({ length: 300_000 }, (_, i) => i % 251));

function fakeUpstream(opts: { cut?: number; noLength?: boolean; delayMs?: number } = {}) {
  const calls: { range: string | undefined }[] = [];
  let cutUsed = false;
  return {
    calls,
    deps: {
      resolve: async () => ({ url: "https://isure.stream.qqmusic.qq.com/a.mp3", type: "audio/mpeg", ext: "mp3" as const }),
      stream: async (_url: string, options: SafeStreamOptions): Promise<SafeStream> => {
        const range = (options.headers as Record<string, string> | undefined)?.Range;
        calls.push({ range });
        const m = range ? /bytes=(\d+)-(\d*)/.exec(range) : null;
        const start = m ? Number(m[1]) : 0;
        const end = m && m[2] ? Number(m[2]) : AUDIO.length - 1;
        let slice = AUDIO.subarray(start, end + 1);
        const breakHere = opts.cut !== undefined && !cutUsed && !m;
        if (breakHere) cutUsed = true;
        async function* body() {
          for (let i = 0; i < slice.length; i += 20_000) {
            if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
            if (breakHere && i >= opts.cut!) throw Error("upstream interrupted");
            yield Buffer.from(slice.subarray(i, i + 20_000));
          }
        }
        return {
          status: m ? 206 : 200,
          headers: opts.noLength ? {} : { "content-length": String(slice.length) },
          url: "https://isure.stream.qqmusic.qq.com/a.mp3",
          body: body(),
          text: async () => "",
          close: () => {
            slice = Buffer.alloc(0);
          },
        };
      },
    },
  };
}

async function bytesOf(res: Response): Promise<Buffer> {
  return Buffer.from(await res.arrayBuffer());
}

test("progressive media streaming supports Range 0-1, shared in-flight download, and broken-stream resume", async () => {
  const up1 = fakeUpstream({ delayMs: 2 });
  _setMediaDepsForTest(up1.deps);
  try {
    const res = await serve("0001RANGE01", "bytes=0-1");
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), `bytes 0-1/${AUDIO.length}`);
    assert.deepEqual([...(await bytesOf(res))], [0, 1]);

    const [a, b] = await Promise.all([serve("0002SAME02", "bytes=100000-100009"), serve("0002SAME02", null)]);
    assert.equal(a.status, 206);
    assert.deepEqual(await bytesOf(a), AUDIO.subarray(100000, 100010));
    assert.equal(b.status, 200);
    assert.deepEqual(await bytesOf(b), AUDIO);
    assert.equal(up1.calls.filter((c) => !c.range).length, 2); // once for 0001RANGE01, once for 0002SAME02
  } finally {
    _setMediaDepsForTest();
  }

  const up2 = fakeUpstream({ cut: 120_000 });
  _setMediaDepsForTest(up2.deps);
  try {
    const res = await serve("0003CUT003", null);
    assert.deepEqual(await bytesOf(res), AUDIO);
    assert.ok(up2.calls.some((c) => c.range === "bytes=120000-"));
  } finally {
    _setMediaDepsForTest();
  }
});

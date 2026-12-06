import { zzcSign, encodeAG1Request, decodeAG1Response } from "@jixun/qmweb-sign";
import { dayKey, nowMs } from "../time.ts";
import { safeRequest } from "../net.ts";
import { claimRenewal, loadAccount, saveAccount, type Account } from "./account.ts";
import type { AlbumInfo, ChartItem, Line, PlaylistSummary, SingerInfo, Song } from "./types.ts";

function account(): Account | null {
  return loadAccount();
}

const referer = "https://y.qq.com/";

export type RawSong = {
  mid: string;
  id: number;
  name: string;
  singer?: { mid?: string; name: string }[];
  album?: { mid?: string; name?: string };
  interval?: number;
  file?: { media_mid?: string; try_begin?: number };
  type?: number;
};

export function song(s: RawSong): Song {
  return {
    mid: s.mid,
    id: s.id,
    title: s.name,
    artist: s.singer?.map((x) => x.name).join(" / ") || "",
    album: s.album?.mid || "",
    ...(s.album?.name ? { albumName: s.album.name } : {}),
    ...(s.singer?.[0]?.mid ? { singerMid: s.singer[0].mid } : {}),
    seconds: s.interval || 0,
    ...chorusOf(s),
  };
}

function chorusOf(s: RawSong): { chorus?: number } {
  const ms = Number(s.file?.try_begin);
  const sec = ms / 1000;
  return Number.isFinite(sec) && sec > 0 && (!s.interval || sec < s.interval)
    ? { chorus: Math.round(sec * 10) / 10 }
    : {};
}

let rpcForTest: ((module: string, method: string, param: object) => Promise<unknown>) | null = null;

export function _setRpcForTest(fn?: (module: string, method: string, param: object) => Promise<unknown>) {
  rpcForTest = fn ?? null;
  playlistPages.clear();
}

export async function rpc<T>(
  module: string,
  method: string,
  param: object,
  fields = rpcForTest ? undefined : account()?.fields,
) {
  if (rpcForTest) return (await rpcForTest(module, method, param)) as T;
  if (!fields) throw Error("请上传 QQ 音乐登录态");
  const uin = (fields.uin || fields.qqmusic_uin || "").replace(/^o/, "");
  const response = await safeRequest("https://u.y.qq.com/cgi-bin/musicu.fcg", {
    method: "POST",
    credentialed: true,
    maxRedirects: 0,
    headers: {
      "Content-Type": "application/json",
      Referer: referer,
      Cookie: Object.entries(fields)
        .map(([k, v]) => k + "=" + v)
        .join("; "),
    },
    body: JSON.stringify({
      comm: {
        ct: 24,
        cv: 0,
        format: "json",
        uin,
        authst: fields.qm_keyst || fields.qqmusic_key,
        tmeLoginType: Number(fields.tmeLoginType || 2),
      },
      req: { module, method, param },
    }),
  });
  if (response.status !== 200) throw Error("QQ 音乐连接失败");
  const j = JSON.parse(response.text);
  if (j.code !== 0 || j.req?.code !== 0) throw Error("QQ 音乐暂未接受这次请求");
  return j.req.data as T;
}

const DETAIL_TTL = 30 * 60 * 1000;
const SOURCE_TTL = 10 * 60 * 1000;
const CACHE_MAX = 300;
const detailCache = new Map<string, { at: number; track: RawSong }>();
const sourceCache = new Map<string, { at: number; link: SourceLink }>();

function remember<V>(map: Map<string, { at: number } & V>, key: string, value: { at: number } & V) {
  map.delete(key);
  map.set(key, value);
  while (map.size > CACHE_MAX) map.delete(map.keys().next().value!);
}

export function _resetQqCacheForTest() {
  detailCache.clear();
  sourceCache.clear();
}

export async function detail(mid: string) {
  if (!/^[A-Za-z0-9]{4,32}$/.test(mid)) throw Error("歌曲编号有误");
  const hit = detailCache.get(mid);
  if (hit && nowMs() - hit.at < DETAIL_TTL) return hit.track;
  const { track_info } = await rpc<{ track_info: RawSong }>(
    "music.pf_song_detail_svr",
    "get_song_detail_yqq",
    { song_mid: mid },
  );
  if (!track_info?.mid) throw Error("没有找到这首歌");
  remember(detailCache, mid, { at: nowMs(), track: track_info });
  return track_info;
}

export type SourceLink = { url: string; type: string; ext: "mp3" | "m4a" };

export async function playableSource(s: RawSong, fresh = false): Promise<SourceLink> {
  const hit = sourceCache.get(s.mid);
  if (!fresh && hit && nowMs() - hit.at < SOURCE_TTL) return hit.link;
  const link = await source(s);
  remember(sourceCache, s.mid, { at: nowMs(), link });
  return link;
}

export async function source(s: RawSong, fields = account()?.fields): Promise<SourceLink> {
  const media = s.file?.media_mid;
  if (!media) throw Error("没有可播放的歌曲版本");
  for (const [prefix, ext] of [
    ["M800", "mp3"],
    ["M500", "mp3"],
    ["C400", "m4a"],
  ] as const) {
    const data = await rpc<{ midurlinfo?: { purl: string }[] }>(
      "vkey.GetVkeyServer",
      "CgiGetVkey",
      {
        guid: "1000000000",
        songmid: [s.mid],
        songtype: [0],
        uin: (fields?.uin || "").replace(/^o/, ""),
        loginflag: 1,
        platform: "20",
        filename: [prefix + media + "." + ext],
      },
      fields,
    );
    const path = data.midurlinfo?.[0]?.purl;
    if (path && !/^[a-z]+:|^\/|\\/i.test(path) && !/试听|trial|preview/i.test(path)) {
      return {
        url: "https://isure.stream.qqmusic.qq.com/" + path,
        type: ext === "m4a" ? "audio/mp4" : "audio/mpeg",
        ext,
      };
    }
  }
  throw Error("这首歌没有可播放的整曲");
}

export async function search(query: string) {
  const data = await rpc<{ body?: { song?: { list?: RawSong[] } } }>(
    "music.search.SearchCgiService",
    "DoSearchForQQMusicDesktop",
    { search_type: 0, query: query.slice(0, 100), page_num: 1, num_per_page: 30 },
  );
  return (data.body?.song?.list || []).map(song);
}

export type SearchKind = "song" | "singer" | "album" | "playlist";

export async function searchByKind(
  query: string,
  kind: SearchKind,
): Promise<{
  songs?: Song[];
  singers?: SingerInfo[];
  albums?: AlbumInfo[];
  playlists?: PlaylistSummary[];
}> {
  const q = query.trim().slice(0, 100);
  if (!q) return { songs: [], singers: [], albums: [], playlists: [] };
  const typeMap: Record<SearchKind, number> = { song: 0, singer: 1, album: 2, playlist: 3 };
  const data = await rpc<{
    body?: {
      song?: { list?: RawSong[] };
      singer?: { list?: { singerMID?: string; singerMid?: string; singerName?: string; name?: string }[] };
      album?: { list?: { albumMID?: string; albumMid?: string; albumName?: string; singerName?: string; publicTime?: string }[] };
      songlist?: { list?: { dissid?: string | number; dissname?: string; song_count?: number; imgurl?: string }[] };
    };
  }>("music.search.SearchCgiService", "DoSearchForQQMusicDesktop", {
    search_type: typeMap[kind],
    query: q,
    page_num: 1,
    num_per_page: 30,
  });
  if (kind === "song") return { songs: (data.body?.song?.list || []).map(song) };
  if (kind === "singer") {
    return {
      singers: (data.body?.singer?.list || [])
        .map((item) => ({
          mid: String(item.singerMID || item.singerMid || ""),
          name: String(item.singerName || item.name || ""),
        }))
        .filter((item) => item.mid && item.name),
    };
  }
  if (kind === "album") {
    return {
      albums: (data.body?.album?.list || [])
        .map((item) => ({
          mid: String(item.albumMID || item.albumMid || ""),
          name: String(item.albumName || ""),
          artist: String(item.singerName || ""),
          publishDate: String(item.publicTime || ""),
        }))
        .filter((item) => item.mid && item.name),
    };
  }
  return {
    playlists: (data.body?.songlist?.list || [])
      .map((item) => ({
        id: String(item.dissid || ""),
        title: String(item.dissname || ""),
        dir: 0,
        count: Number(item.song_count || 0),
        cover: normalizeCoverUrl(String(item.imgurl || "")),
      }))
      .filter((item) => item.id && item.title),
  };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function parseLrcWithTrans(lyricRaw: string, transRaw = ""): Line[] {
  const parse = (raw: string) => {
    const out: { at: number; text: string }[] = [];
    for (const row of decodeHtmlEntities(raw).split(/\r?\n/)) {
      const text = row.replace(/\[[^\]]+\]/g, "").replace(/\u00a0/g, " ").trim();
      if (!text || text === "//" || text.includes("QQ音乐享有本翻译作品的著作权")) continue;
      for (const m of row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) {
        out.push({ at: Number(m[1]) * 60 + Number(m[2]), text });
      }
    }
    return out.sort((a, b) => a.at - b.at);
  };
  const lines: Line[] = parse(lyricRaw);
  const trans = parse(transRaw);
  if (trans.length === 0) return lines;
  for (const line of lines) {
    const hit = trans.find((t) => Math.abs(t.at - line.at) <= 0.08);
    if (hit && hit.text !== line.text) line.trans = hit.text;
  }
  return lines;
}

function decodeLyricField(raw: unknown): string {
  const s = String(raw || "");
  if (!s) return "";
  if (s.includes("[0")) return s;
  try {
    return Buffer.from(s, "base64").toString("utf8");
  } catch {
    return s;
  }
}

export async function lyrics(mid: string, songId?: number): Promise<Line[]> {
  try {
    const id = songId && songId > 0 ? songId : (await detail(mid)).id;
    const data = await rpc<{ lyric?: string; trans?: string }>(
      "music.musichallSong.PlayLyricInfo",
      "GetPlayLyricInfo",
      { songID: id, songMid: mid, trans: 1, roma: 0, qrc: 0, crypt: 0 },
    );
    const lrc = decodeLyricField(data?.lyric);
    const trans = decodeLyricField(data?.trans);
    if (lrc) return parseLrcWithTrans(lrc, trans);
  } catch {
    // Fall back to public lyric endpoint
  }
  const url = new URL("https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg");
  url.search = new URLSearchParams({ songmid: mid, format: "json", nobase64: "1", g_tk: "5381" }).toString();
  const r = await safeRequest(url.href, { credentialed: false, headers: { Referer: referer }, maxBytes: 512000 });
  const parsed = JSON.parse(r.text) as { lyric?: string; trans?: string };
  return parseLrcWithTrans(String(parsed.lyric || ""), String(parsed.trans || ""));
}

function normalizeCoverUrl(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  return s.startsWith("http://") ? "https://" + s.slice(7) : s;
}

async function profileAsset<T>(fields: Record<string, string>, uin: string, reqtype: 2 | 3): Promise<T | null> {
  if (!uin) return null;
  const url =
    "https://c.y.qq.com/fav/fcgi-bin/fcg_get_profile_order_asset.fcg?" +
    new URLSearchParams({
      ct: "24",
      cv: "0",
      format: "json",
      inCharset: "utf8",
      outCharset: "utf-8",
      cid: "205360956",
      userid: uin,
      reqtype: String(reqtype),
      sin: "0",
      ein: "50",
    }).toString();
  const response = await safeRequest(url, {
    credentialed: true,
    maxRedirects: 0,
    headers: {
      Referer: referer,
      Cookie: Object.entries(fields)
        .map(([k, v]) => k + "=" + v)
        .join("; "),
    },
  });
  if (response.status !== 200) return null;
  const j = JSON.parse(response.text) as { code?: number; data?: T };
  return j.code === 0 && j.data ? j.data : null;
}

async function favPlaylists(fields: Record<string, string>, uin: string): Promise<PlaylistSummary[]> {
  const data = await profileAsset<{
    cdlist?: { dissid?: string | number; dissname?: string; songnum?: number; logo?: string }[];
  }>(fields, uin, 3);
  return (data?.cdlist || [])
    .filter((c) => c.dissid && c.dissname)
    .map((c) => ({
      id: String(c.dissid),
      title: decodeHtmlEntities(String(c.dissname || "")),
      dir: 0,
      count: Number(c.songnum || 0),
      cover: normalizeCoverUrl(String(c.logo || "")),
      kind: "fav" as const,
    }));
}

type RawFavAlbum = {
  albummid?: string;
  album_mid?: string;
  albumMid?: string;
  albumname?: string;
  album_name?: string;
  albumName?: string;
  singername?: string;
  singerName?: string;
  singer?: { name?: string }[] | string;
};

export function favAlbumOf(a: RawFavAlbum): AlbumInfo | null {
  const mid = String(a.albummid || a.album_mid || a.albumMid || "");
  const name = decodeHtmlEntities(String(a.albumname || a.album_name || a.albumName || ""));
  if (!/^[A-Za-z0-9]{4,32}$/.test(mid) || !name) return null;
  const artist =
    a.singername ||
    a.singerName ||
    (Array.isArray(a.singer)
      ? a.singer.map((x) => x.name || "").filter(Boolean).join(" / ")
      : a.singer) ||
    "";
  return { mid, name, artist: decodeHtmlEntities(String(artist)), publishDate: "" };
}

export async function favAlbums(): Promise<AlbumInfo[]> {
  const fields = account()?.fields;
  const uin = (fields?.uin || fields?.qqmusic_uin || "").replace(/^o/, "");
  if (!fields) return [];
  const data = await profileAsset<{ albumlist?: RawFavAlbum[] }>(fields, uin, 2);
  return (data?.albumlist || []).map(favAlbumOf).filter((a): a is AlbumInfo => a !== null);
}

export async function playlists(opts?: {
  fetchOwn?: () => Promise<
    { dirId: number; dirName: string; tid: string | number; songNum?: number; picUrl?: string }[]
  >;
  fetchFav?: () => Promise<PlaylistSummary[]>;
  fetchFirstAlbum?: (id: string) => Promise<string>;
}): Promise<PlaylistSummary[]> {
  const fields = account()?.fields;
  const uin = (fields?.uin || fields?.qqmusic_uin || "").replace(/^o/, "");
  const [ownRaw, favRaw] = await Promise.all([
    opts?.fetchOwn
      ? opts.fetchOwn()
      : rpc<{
          v_playlist?: {
            dirId: number;
            dirName: string;
            tid: string | number;
            songNum?: number;
            picUrl?: string;
          }[];
        }>("music.musicasset.PlaylistBaseRead", "GetPlaylistByUin", { uin }).then(
          (d) => d.v_playlist || [],
        ),
    opts?.fetchFav
      ? opts.fetchFav()
      : fields
        ? favPlaylists(fields, uin).catch(() => [])
        : Promise.resolve([]),
  ]);

  const own: PlaylistSummary[] = ownRaw
    .filter((p) => Number(p.dirId) !== 201)
    .map((p) => ({
      id: String(p.tid),
      title: p.dirName,
      dir: p.dirId,
      count: Number(p.songNum || 0),
      cover: normalizeCoverUrl(String(p.picUrl || "")),
      kind: "own" as const,
    }));

  const seen = new Set(own.map((p) => p.id));
  const fav = favRaw
    .filter((p) => p.id && !seen.has(p.id))
    .map((p) => ({ ...p, kind: "fav" as const }));

  const all = [...own, ...fav];
  const getFirstAlbum =
    opts?.fetchFirstAlbum ??
    (async (id: string) => {
      const p = await playlist(id, 0);
      return p.songs[0]?.album || "";
    });

  await Promise.all(
    all.map(async (item) => {
      if (item.cover || item.count <= 0) return;
      const alb = await getFirstAlbum(item.id).catch(() => "");
      if (alb) item.cover = `/api/una-aure?op=cover&size=s&id=${encodeURIComponent(alb)}`;
    }),
  );

  return all;
}

const PLAYLIST_TTL_MS = 10 * 60_000;
const playlistPages = new Map<string, { at: number; page: { songs: Song[]; total: number } }>();

export async function playlist(id: string, offset: number) {
  const liked = id === "liked";
  if (!liked && !/^\d{1,18}$/.test(id)) throw Error("歌单编号有误");
  const cacheKey = `${id}:${offset}`;
  const hit = liked ? undefined : playlistPages.get(cacheKey);
  if (hit && nowMs() - hit.at < PLAYLIST_TTL_MS) return hit.page;
  const page = await fetchPlaylistPage(id, offset, liked);
  if (!liked && page.songs.length > 0) {
    if (playlistPages.size > 200) playlistPages.clear();
    playlistPages.set(cacheKey, { at: nowMs(), page });
  }
  return page;
}

async function fetchPlaylistPage(id: string, offset: number, liked: boolean) {
  const d = await rpc<{ songlist: RawSong[]; total_song_num: number }>(
    "music.srfDissInfo.DissInfo",
    "CgiGetDiss",
    {
      disstid: liked ? 0 : Number(id),
      dirid: liked ? 201 : 0,
      tag: true,
      song_begin: offset,
      song_num: 100,
      userinfo: true,
      orderlist: true,
      ...(liked ? { enc_host_uin: account()?.fields.euin } : {}),
    },
  );
  return { songs: (d.songlist || []).map(song), total: d.total_song_num || 0 };
}

export function beijingDay(now = nowMs()): string {
  return dayKey(now);
}

let dailyIdCache: { day: string; id: string } | null = null;
let dailySongsCache: { day: string; songs: Song[] } | null = null;

export function _resetDailyCacheForTest() {
  dailyIdCache = null;
  dailySongsCache = null;
  playlistPages.clear();
}

export async function recommend(opts?: {
  now?: number;
  fetchFeedId?: () => Promise<string>;
  fetchPlaylist?: (id: string) => Promise<Song[]>;
}) {
  const today = beijingDay(opts?.now);
  if (dailySongsCache && dailySongsCache.day === today && dailySongsCache.songs.length > 0) {
    return dailySongsCache.songs;
  }
  const getFeedId =
    opts?.fetchFeedId ??
    (async () => {
      type Card = { title?: string; subtype?: number; id?: string | number };
      const feed = await rpc<{ v_shelf?: { v_niche?: { v_card?: Card[] }[] }[] }>(
        "music.recommend.RecommendFeed",
        "get_recommend_feed",
        {},
      );
      const cards = (feed.v_shelf || []).flatMap((s) => (s.v_niche || []).flatMap((n) => n.v_card || []));
      const daily = cards.find(
        (c) => Number(c.subtype) === 510 || String(c.title || "").includes("每日30首"),
      );
      if (!daily?.id) throw Error("QQ 音乐今日推荐暂不可用");
      return String(daily.id);
    });
  const getSongs = opts?.fetchPlaylist ?? (async (id: string) => (await playlist(id, 0)).songs);

  try {
    let dailyId: string;
    if (dailyIdCache && dailyIdCache.day === today) {
      dailyId = dailyIdCache.id;
    } else {
      dailyId = await getFeedId();
      dailyIdCache = { day: today, id: dailyId };
    }
    const songs = await getSongs(dailyId);
    if (songs.length > 0) {
      dailySongsCache = { day: today, songs };
    }
    return songs;
  } catch (err) {
    if (dailySongsCache && dailySongsCache.day === today && dailySongsCache.songs.length > 0) {
      return dailySongsCache.songs;
    }
    throw err;
  }
}

/** Default QQ Music chart (`topId = 16` = Korea chart; override via `QQ_CHART_TOP_ID` env var if desired). */
export const DEFAULT_CHART_TOP_ID = Number(process.env.QQ_CHART_TOP_ID) || 16;

export async function chartByTopId(topId = DEFAULT_CHART_TOP_ID): Promise<{ period: string; items: ChartItem[] }> {
  const d = await rpc<{
    data?: {
      period?: string;
      song?: { rank: number; rankType: number; rankValue: string; songId: number }[];
    };
    songInfoList?: RawSong[];
  }>("musicToplist.ToplistInfoServer", "GetDetail", { topId, offset: 0, num: 100, period: "" });
  const meta = d.data?.song || [];
  const infos = d.songInfoList || [];
  const byId = new Map(infos.map((item) => [item.id, item]));
  const items: ChartItem[] = [];
  for (let i = 0; i < meta.length; i++) {
    const m = meta[i]!;
    const raw = byId.get(m.songId) ?? infos[i];
    if (!raw?.mid) continue;
    const rt = (
      m.rankType === 1 || m.rankType === 2 || m.rankType === 3 || m.rankType === 4 ? m.rankType : 3
    ) as 1 | 2 | 3 | 4;
    items.push({ rank: m.rank || i + 1, rankType: rt, rankValue: String(m.rankValue || ""), song: song(raw) });
  }
  return { period: String(d.data?.period || ""), items };
}

export async function koreaChart(): Promise<{ period: string; items: ChartItem[] }> {
  return chartByTopId(DEFAULT_CHART_TOP_ID);
}

export async function singerDetail(singerMid: string): Promise<SingerInfo> {
  if (!/^[A-Za-z0-9]{4,32}$/.test(singerMid)) throw Error("歌手编号有误");
  const d = await rpc<{ singer_list?: { basic_info?: { singer_mid?: string; name?: string } }[] }>(
    "music.musichallSinger.SingerInfoInter",
    "GetSingerDetail",
    { singer_mids: [singerMid], basic_singer_info: 1, ex_singer_info: 0 },
  );
  const info = d.singer_list?.[0]?.basic_info;
  return { mid: info?.singer_mid || singerMid, name: info?.name || "" };
}

export async function singerSongs(
  singerMid: string,
  order: "hot" | "new" = "hot",
  begin = 0,
  num = 50,
): Promise<{ songs: Song[]; total: number }> {
  if (!/^[A-Za-z0-9]{4,32}$/.test(singerMid)) throw Error("歌手编号有误");
  const d = await rpc<{ songList?: { songInfo: RawSong }[]; totalNum?: number }>(
    "musichall.song_list_server",
    "GetSingerSongList",
    { singerMid, begin, num, order: order === "hot" ? 1 : 0 },
  );
  return { songs: (d.songList || []).map((x) => song(x.songInfo)), total: d.totalNum || 0 };
}

export async function singerAlbums(
  singerMid: string,
  begin = 0,
  num = 30,
): Promise<{ albums: AlbumInfo[]; total: number }> {
  if (!/^[A-Za-z0-9]{4,32}$/.test(singerMid)) throw Error("歌手编号有误");
  const d = await rpc<{
    albumList?: {
      albumMid: string;
      albumName: string;
      singerName?: string;
      publishDate?: string;
      albumType?: string;
    }[];
    total?: number;
  }>("music.musichallAlbum.AlbumListServer", "GetAlbumList", {
    singerMid,
    begin,
    num,
    order: 0,
  });
  return {
    albums: (d.albumList || []).map((a) => ({
      mid: a.albumMid,
      name: a.albumName,
      artist: a.singerName || "",
      publishDate: a.publishDate || "",
      albumType: a.albumType || "",
    })),
    total: d.total || 0,
  };
}

export async function albumSongs(albumMid: string): Promise<{ songs: Song[]; total: number }> {
  if (!/^[A-Za-z0-9]{4,32}$/.test(albumMid)) throw Error("专辑编号有误");
  const d = await rpc<{ songList?: { songInfo: RawSong }[]; totalNum?: number }>(
    "music.musichallAlbum.AlbumSongList",
    "GetAlbumSongList",
    { albumMid, begin: 0, num: 100, order: 2 },
  );
  return { songs: (d.songList || []).map((x) => song(x.songInfo)), total: d.totalNum || 0 };
}

export async function followedSingers(
  from = 0,
  size = 50,
): Promise<{ singers: SingerInfo[]; total: number; hasMore: boolean }> {
  const d = await rpc<{
    Total?: number;
    HasMore?: boolean;
    List?: { MID?: string; Name?: string }[];
  }>("music.concern.RelationList", "GetFollowSingerList", { From: from, Size: size });
  const singers = (d.List || [])
    .map((x) => ({ mid: String(x.MID || ""), name: String(x.Name || "") }))
    .filter((x) => x.mid && x.name);
  return { singers, total: Number(d.Total || singers.length), hasMore: Boolean(d.HasMore) };
}

export async function isFollowingSinger(singerMid: string): Promise<boolean> {
  if (!/^[A-Za-z0-9]{4,32}$/.test(singerMid)) return false;
  try {
    const d = await rpc<{ map_singer_status?: Record<string, number> }>(
      "Concern.ConcernSystemServer",
      "cgi_qry_concern_status",
      { vec_userinfo: [{ usertype: 1, userid: singerMid }], opertype: 5, encrypt_singerid: 1 },
    );
    return Object.values(d.map_singer_status || {}).some((v) => Number(v) === 1);
  } catch {
    return false;
  }
}

export async function recentPlayQQ(): Promise<{ song: Song; at: number }[]> {
  const d = await rpc<{
    data?: { songList?: { track?: RawSong; lastTime?: number }[] };
  }>("music.musicasset.PlayRecentlyRead", "GetPlayRecentlyInfo", { type: 2 });
  return (d.data?.songList || [])
    .filter((x): x is { track: RawSong; lastTime?: number } => Boolean(x.track?.mid))
    .map((x) => ({
      song: song(x.track),
      at: Number(x.lastTime || 0) * 1000,
    }));
}

function safeCode(v: unknown): number | string {
  return typeof v === "number" && Number.isSafeInteger(v) ? v : v == null ? "missing" : typeof v;
}

/**
 * Signed QQ Music web write RPC (`musics.fcg?encoding=ag-1&sign=...`),
 * powered by MIT-licensed `@jixun/qmweb-sign`.
 * Web-only actions (heart/like, follow singer, recent play sync); NEVER exposed as MCP tools.
 */
async function callSignedQQWrite<T>(
  module: string,
  method: string,
  param: object,
  fields: Record<string, string> | undefined,
  request = safeRequest,
): Promise<{ status: number; code: unknown; requestCode: unknown; data: T | undefined }> {
  if (!fields) throw Error("请上传 QQ 音乐登录态");
  const key = fields.qm_keyst || fields.qqmusic_key || "";
  let gtk = 5381;
  for (const ch of key) gtk = (gtk + (gtk << 5) + ch.charCodeAt(0)) | 0;
  gtk &= 0x7fffffff;
  const body = JSON.stringify({
    comm: {
      cv: 4747474,
      ct: 24,
      format: "json",
      inCharset: "utf-8",
      outCharset: "utf-8",
      notice: 0,
      platform: "yqq.json",
      needNewCode: 1,
      uin: Number((fields.uin || fields.qqmusic_uin || "").replace(/^o/, "")),
      g_tk_new_20200303: gtk,
      g_tk: gtk,
    },
    req_1: { module, method, param },
  });
  const sign = zzcSign(body);
  const encryptedBase64 = await encodeAG1Request(body);
  const response = await request("https://u6.y.qq.com/cgi-bin/musics.fcg?encoding=ag-1&sign=" + sign, {
    method: "POST",
    credentialed: true,
    maxRedirects: 0,
    headers: {
      "Content-Type": "text/plain",
      Accept: "application/octet-stream",
      Referer: referer,
      Origin: "https://y.qq.com",
      Cookie: Object.entries(fields)
        .map(([k, v]) => k + "=" + v)
        .join("; "),
    },
    body: encryptedBase64,
  });
  if (response.status !== 200) throw Error("QQ 音乐连接失败");
  const bytes = response.bytes;
  const text =
    bytes[0] === 123 ? bytes.toString("utf8") : decodeAG1Response(Uint8Array.from(bytes));
  const reply = JSON.parse(text);
  const result = reply?.req_1;
  return {
    status: response.status,
    code: reply?.code,
    requestCode: result?.code,
    data: result?.data as T | undefined,
  };
}

export async function writeQQPlaylist(
  method: "AddSonglist" | "DelSonglist",
  param: { dirId: number; v_songInfo: { songId: number; songType: number }[] },
  fields: Record<string, string> | undefined,
  request = safeRequest,
): Promise<{ retCode: number }> {
  const r = await callSignedQQWrite<{ retCode?: unknown }>(
    "music.musicasset.PlaylistDetailWrite",
    method,
    param,
    fields,
    request,
  );
  if (r.code !== 0 || r.requestCode !== 0 || r.data?.retCode !== 0) {
    console.warn("[audimus] QQ 红心回执异常", {
      operation: method === "AddSonglist" ? "add" : "remove",
      status: r.status,
      code: safeCode(r.code),
      requestCode: safeCode(r.requestCode),
      retCode: safeCode(r.data?.retCode),
    });
    throw Error(
      r.requestCode === 80105 ? "QQ 音乐拒绝收藏，请更新登录态后重试" : "QQ 音乐未确认收藏操作",
    );
  }
  return { retCode: 0 };
}

export async function reportRecentPlayQQ(
  selected: Song,
  playedAtMs = nowMs(),
  fields: Record<string, string> | undefined = rpcForTest ? undefined : account()?.fields,
  request = safeRequest,
): Promise<void> {
  const songId =
    selected.id > 0 ? selected.id : (await detail(selected.mid).catch(() => null))?.id || 0;
  if (!songId) throw Error("缺少歌曲数字编号");
  const lastTime = Math.max(1, Math.floor(playedAtMs / 1000));
  const param = { data: [{ id: String(songId), lastTime, listenCnt: 1, type: 2 }] };
  if (rpcForTest) {
    const d = await rpc<{ ret?: unknown }>(
      "music.musicasset.PlayRecentlyWrite",
      "ReportPlayRecentlyInfo",
      param,
    );
    if (d?.ret !== 0) throw Error("QQ 音乐未确认最近播放同步");
    return;
  }
  const r = await callSignedQQWrite<{ ret?: unknown }>(
    "music.musicasset.PlayRecentlyWrite",
    "ReportPlayRecentlyInfo",
    param,
    fields,
    request,
  );
  if (r.code !== 0 || r.requestCode !== 0 || r.data?.ret !== 0) {
    console.warn("[audimus] QQ 最近播放同步回执异常", {
      status: r.status,
      code: safeCode(r.code),
      requestCode: safeCode(r.requestCode),
      ret: safeCode(r.data?.ret),
    });
    throw Error(
      r.requestCode === 80105
        ? "QQ 音乐拒绝写入最近播放，请更新登录态后重试"
        : "QQ 音乐未确认最近播放同步",
    );
  }
}

export async function followSingerQQ(
  singerMid: string,
  follow: boolean,
  fields: Record<string, string> | undefined = rpcForTest ? undefined : account()?.fields,
  request = safeRequest,
): Promise<void> {
  if (!/^[A-Za-z0-9]{4,32}$/.test(singerMid)) throw Error("歌手编号有误");
  const param = {
    opertype: follow ? 0 : 1,
    source: 0,
    userinfo: { usertype: 1, userid: singerMid },
    encrypt_singerid: 1,
  };
  if (rpcForTest) {
    const d = await rpc<{ code?: unknown }>("Concern.ConcernSystemServer", "cgi_concern_user_v2", param);
    if (d?.code !== 0) throw Error("QQ 音乐未确认关注操作");
    return;
  }
  const r = await callSignedQQWrite<{ code?: unknown }>(
    "Concern.ConcernSystemServer",
    "cgi_concern_user_v2",
    param,
    fields,
    request,
  );
  if (r.code !== 0 || r.requestCode !== 0 || r.data?.code !== 0) {
    console.warn("[audimus] QQ 关注歌手回执异常", {
      operation: follow ? "follow" : "unfollow",
      status: r.status,
      code: safeCode(r.code),
      requestCode: safeCode(r.requestCode),
      dataCode: safeCode(r.data?.code),
    });
    throw Error(
      r.requestCode === 80105 ? "QQ 音乐拒绝关注操作，请更新登录态后重试" : "QQ 音乐未确认关注操作",
    );
  }
}

/**
 * Maps QQ Music track `type` to `v_songInfo.songType` when modifying playlists:
 * 0/1 -> 0 (standard songs), 5/111/112/113 -> unchanged, others -> 1 (per L-1124/QQMusicApi #306).
 */
export function writeSongType(type: unknown): number {
  const t = Number(type);
  if (!Number.isInteger(t) || t === 0 || t === 1) return 0;
  return [5, 111, 112, 113].includes(t) ? t : 1;
}

export async function likeQQ(selected: Song, like: boolean) {
  const track = await detail(selected.mid).catch(() => null);
  const songId = track?.id || (selected.id > 0 ? selected.id : 0);
  if (!songId) throw Error("缺少歌曲数字编号");
  const songType = writeSongType(track?.type);
  const method = like ? "AddSonglist" : "DelSonglist";
  const param = { dirId: 201, v_songInfo: [{ songId, songType }] };
  const d = rpcForTest
    ? await rpc<{ retCode: number }>("music.musicasset.PlaylistDetailWrite", method, param)
    : await writeQQPlaylist(method, param, account()?.fields);
  if (d?.retCode !== 0) {
    const retCode = d?.retCode;
    console.warn("[audimus] QQ 红心回执异常", {
      operation: like ? "add" : "remove",
      songType,
      readType: track?.type ?? "missing",
      retCode: Number.isSafeInteger(retCode) ? retCode : retCode == null ? "missing" : typeof retCode,
    });
    throw Error("QQ 音乐未确认收藏操作");
  }
  void verifyLike(selected.mid, like).catch(() => {});
}

async function verifyLike(mid: string, like: boolean) {
  let found = false;
  for (let offset = 0; offset < 3000; ) {
    const p = await playlist("liked", offset);
    found = p.songs.some((s) => s.mid === mid);
    offset += p.songs.length;
    if (found || !p.songs.length || offset >= p.total) break;
  }
  if (found !== like) console.warn(`[audimus] 红心异步核对不一致 mid=${mid} like=${like}`);
}

type LoginReply = {
  musicid?: number | string;
  musickey?: string;
  musickeyCreateTime?: number;
  keyExpiresIn?: number;
  openid?: string;
  refresh_token?: string;
  access_token?: string;
  expired_at?: number;
  refresh_key?: string;
};

export function renewedAccount(old: Account, reply: LoginReply, at: number): Account | null {
  const id = (old.fields.uin || old.fields.qqmusic_uin || "").replace(/^o/, "");
  const expires = (Number(reply.musickeyCreateTime) + Number(reply.keyExpiresIn)) * 1000;
  if (
    !old.grant ||
    !id ||
    String(reply.musicid) !== id ||
    !reply.musickey ||
    !/^[!-~]{1,8192}$/.test(reply.musickey) ||
    reply.musickey.includes(";") ||
    reply.musickey === (old.fields.qm_keyst || old.fields.qqmusic_key) ||
    !Number.isSafeInteger(expires) ||
    expires <= Math.max(at, old.expires)
  ) {
    return null;
  }
  return {
    fields: { ...old.fields, qm_keyst: reply.musickey, qqmusic_key: reply.musickey },
    expires,
    grant: {
      openid: reply.openid || old.grant.openid,
      accessToken: reply.access_token || old.grant.accessToken,
      refreshToken: reply.refresh_token || old.grant.refreshToken,
      accessExpires: reply.expired_at || old.grant.accessExpires,
      refreshKey: reply.refresh_key || old.grant.refreshKey,
    },
  };
}

export async function renewMusicAccount() {
  const ticket = claimRenewal();
  if (!ticket) return;
  const old = account();
  if (!old?.grant) return;
  const { fields, grant } = old;
  const id = (fields.uin || fields.qqmusic_uin || "").replace(/^o/, "");
  const reply = await rpc<LoginReply>(
    "music.login.LoginServer",
    "Login",
    {
      openid: grant.openid,
      access_token: grant.accessToken,
      refresh_token: grant.refreshToken,
      expired_in: grant.accessExpires,
      musicid: Number(id),
      musickey: fields.qm_keyst || fields.qqmusic_key,
      refresh_key: grant.refreshKey || "",
      loginMode: 2,
    },
    fields,
  );
  const next = renewedAccount(old, reply, nowMs());
  if (!next) return;

  const sample = await rpc<{ track_info: RawSong }>(
    "music.pf_song_detail_svr",
    "get_song_detail_yqq",
    { song_mid: "0039MnYb0qxYhV" },
    next.fields,
  );
  const link = await source(sample.track_info, next.fields);
  const probe = await safeRequest(link.url, {
    credentialed: false,
    maxRedirects: 0,
    maxBytes: 512,
    headers: { Referer: referer, Range: "bytes=0-511" },
  });
  const range = /^bytes 0-511\/(\d+)$/.exec(probe.headers["content-range"] || "");
  if (probe.status !== 206 || probe.bytes.length !== 512 || !range || Number(range[1]) < 1000000) {
    return;
  }
  saveAccount(next, ticket);
}

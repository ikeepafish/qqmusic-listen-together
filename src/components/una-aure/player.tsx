import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { postJson } from "../../lib/client/api.ts";
import { editingNow } from "../../lib/client/editing.ts";
import { formatSlashDate, nowMs } from "../../lib/time.ts";
import type {
  AlbumInfo,
  ChartItem,
  DisplayNames,
  Entry,
  NoteEntry,
  NoteLine,
  PlaylistSummary,
  PlayMode,
  RecentItem,
  ShareTicket,
  SingerInfo,
  Song,
} from "../../lib/una-aure/types.ts";
import { CoverBackdrop } from "./cover-backdrop.tsx";
import { DEFAULT_PALETTE, extractCoverPalette, type CoverPalette } from "./cover-color.ts";
import { DebugView } from "./debug-view.tsx";
import {
  clearPendingPick,
  refreshHome,
  refreshLive,
  refreshMarks,
  toast as showToast,
  una,
  useEngine,
} from "./engine.ts";
import { UA_GLASS, uaVars } from "./look.ts";
import { lyricLines } from "./lyric-lines.ts";
import { MiniBar } from "./mini-bar.tsx";
import { useUaNight } from "./night.ts";
import "./player.css";
import type { SearchPool } from "./search-within.ts";
import { SettingsView } from "./settings-view.tsx";
import {
  NotesSheet,
  QueueSheet,
  SEALED_CHANGED,
  SealedList,
  ShareSheet,
  SongMenuSheet,
  type ShareTarget,
} from "./sheets.tsx";
import { TOP_KEYS_TOP } from "./top-keys.tsx";
import {
  ArtistView,
  FollowedSingersView,
  HomeView,
  LikedView,
  PlaylistsView,
  resetUnaSearch,
  SearchView,
  StatsView,
  SubTopBar,
  TrackListView,
  warmCovers,
  type SearchWithin,
  type UnaRoute,
  type UnaSearchKind,
} from "./views-library.tsx";
import { LyricsView, PlayerView } from "./views-player.tsx";

const DEFAULT_NAMES: DisplayNames = { userName: "我", aiName: "AI" };

function chartDay(period: string): string {
  const m = /^(\d{4})_(\d{1,2})$/.exec(period.trim());
  if (!m) return "";
  const year = Number(m[1]);
  const week = Number(m[2]);
  if (week < 1 || week > 53) return "";
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const monday1 = Date.UTC(year, 0, 4) - ((jan4.getUTCDay() + 6) % 7) * 86_400_000;
  const thursday = new Date(monday1 + ((week - 1) * 7 + 3) * 86_400_000);
  return formatSlashDate(thursday.getUTCFullYear(), thursday.getUTCMonth() + 1, thursday.getUTCDate());
}

async function pageThrough(
  id: string,
  alive: () => boolean,
  onChunk: (all: Song[], total: number) => void,
): Promise<boolean> {
  const all: Song[] = [];
  const seen = new Set<string>();
  for (let pageIdx = 0, offset = 0; pageIdx < 30; pageIdx++) {
    const r = await window
      .fetch(`/api/una-aure?op=list&id=${encodeURIComponent(id)}&offset=${offset}`, { cache: "no-store" })
      .catch(() => null);
    if (!alive()) return true;
    if (!r || !r.ok) return pageIdx > 0;
    const d = (await r.json()) as { songs?: Song[]; total?: number };
    const chunk = d?.songs || [];
    const total = d?.total ?? offset + chunk.length;
    for (const s of chunk) {
      if (!seen.has(s.mid)) {
        seen.add(s.mid);
        all.push(s);
      }
    }
    if (!alive()) return true;
    onChunk([...all], total);
    offset += chunk.length;
    if (chunk.length === 0 || offset >= total) break;
  }
  return true;
}

const HOME_ROUTE: UnaRoute = { kind: "home" };

let dailyReq: Promise<Song[] | null> | null = null;
function loadDaily(): Promise<Song[] | null> {
  if (!dailyReq) {
    dailyReq = getList<Song[]>("/api/una-aure?op=daily").then((d) => {
      if (!Array.isArray(d) || d.length === 0) dailyReq = null;
      return d;
    });
  }
  return dailyReq;
}

const playlistSeen = new Map<string, Song[]>();
const TOAST_FADE_MS = 300;
const TOAST_BELOW_KEYS = 88;

async function getList<T>(url: string): Promise<T | null> {
  const r = await window.fetch(url, { cache: "no-store" }).catch(() => null);
  if (!r || !r.ok) return null;
  return (await r.json().catch(() => null)) as T | null;
}

function initialStack(): UnaRoute[] {
  if (typeof window !== "undefined") {
    if (window.location.pathname === "/debug") return [{ kind: "home" }, { kind: "debug" }];
    if (window.location.pathname === "/settings") return [{ kind: "home" }, { kind: "settings" }];
  }
  return [{ kind: "home" }];
}

export function UnaAure({ onLogout }: { onLogout: () => void }) {
  const night = useUaNight();
  const { player, live, loaded, home, toast, flash, marks, pendingPick } = useEngine();
  const [stack, setStack] = useState<UnaRoute[]>(initialStack);
  const [palette, setPalette] = useState<CoverPalette>(DEFAULT_PALETTE);
  const [toastText, setToastText] = useState("");

  const [likedSongs, setLikedSongs] = useState<Song[]>([]);
  const [likedTotal, setLikedTotal] = useState<number | null>(null);
  const [dailySongs, setDailySongs] = useState<Song[]>([]);
  const [dailyFailed, setDailyFailed] = useState(false);
  const [likedAlbums, setLikedAlbums] = useState<AlbumInfo[] | null>(null);
  const [likedAlbumsFailed, setLikedAlbumsFailed] = useState(false);
  const [userPlaylists, setUserPlaylists] = useState<PlaylistSummary[]>([]);
  const [playlistsLoaded, setPlaylistsLoaded] = useState(false);
  const [mergedRecent, setMergedRecent] = useState<RecentItem[]>([]);
  const [singers, setSingers] = useState<SingerInfo[]>([]);
  const [singersTotal, setSingersTotal] = useState<number | null>(null);
  const [singersHasMore, setSingersHasMore] = useState(false);
  const [loadingSingers, setLoadingSingers] = useState(false);
  const [koreaItems, setKoreaItems] = useState<ChartItem[]>([]);
  const [koreaPeriod, setKoreaPeriod] = useState("");
  const [subSongs, setSubSongs] = useState<Song[]>([]);
  const [loadingSub, setLoadingSub] = useState(false);
  const [subFailed, setSubFailed] = useState(false);
  const [draftNotes, setDraftNotes] = useState<NoteEntry[]>([]);

  const [queueOpen, setQueueOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [toastFading, setToastFading] = useState(false);
  const [shareTarget, setShareTarget] = useState<ShareTarget | null>(null);
  const [menuSong, setMenuSong] = useState<Song | null>(null);

  const recentTimerRef = useRef<number | null>(null);
  const recentReqRef = useRef(0);
  const dailyLoadedRef = useRef(false);
  const likeSeq = useRef(new Map<string, number>());
  const followSeq = useRef(new Map<string, number>());

  const names = live?.names ?? DEFAULT_NAMES;
  const current = player.queue[player.index];
  const currentRoute = useMemo(() => stack[stack.length - 1] ?? { kind: "home" as const }, [stack]);
  const baseRoute = useMemo<UnaRoute>(
    () => [...stack].reverse().find((r) => r.kind !== "player" && r.kind !== "lyrics") ?? HOME_ROUTE,
    [stack],
  );
  const likedSet = useMemo(() => new Set(likedSongs.map((s) => s.mid)), [likedSongs]);
  const expired = loaded && (!live?.expires || live.expires <= nowMs());

  const pushRoute = useCallback((r: UnaRoute) => {
    if (r.kind === "search") resetUnaSearch(r.only);
    if (r.kind === "playlist" || r.kind === "album") {
      const seen = r.kind === "playlist" ? playlistSeen.get(r.id) : undefined;
      setSubSongs(seen ?? []);
      setSubFailed(false);
      setLoadingSub(!seen);
    } else if (r.kind === "daily" && !dailyLoadedRef.current) {
      setLoadingSub(true);
    }
    setStack((s) => [...s, r]);
  }, []);

  const retab = useCallback((tab: string) => {
    setStack((s) => {
      const top = s[s.length - 1];
      if (top?.kind === "liked" && (tab === "songs" || tab === "albums")) {
        return [...s.slice(0, -1), { kind: "liked", tab }];
      }
      if (top?.kind === "playlists" && (tab === "own" || tab === "fav")) {
        return [...s.slice(0, -1), { kind: "playlists", tab }];
      }
      return s;
    });
  }, []);

  const popRoute = useCallback(() => {
    setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
  }, []);

  const goHome = useCallback(() => {
    setStack([{ kind: "home" }]);
  }, []);

  const toPlayer = useCallback(() => {
    setStack((s) => {
      const top = s[s.length - 1];
      if (top?.kind === "player") return s;
      if (top?.kind === "lyrics") return s.slice(0, -1);
      return [...s, { kind: "player" }];
    });
  }, []);

  const loadRecent = useCallback(async () => {
    const reqId = ++recentReqRef.current;
    const d = await getList<RecentItem[]>("/api/una-aure?op=recent");
    if (reqId === recentReqRef.current && Array.isArray(d)) setMergedRecent(d);
  }, []);

  const scheduleLoadRecent = useCallback(() => {
    if (recentTimerRef.current !== null) window.clearTimeout(recentTimerRef.current);
    recentTimerRef.current = window.setTimeout(() => {
      recentTimerRef.current = null;
      void loadRecent();
    }, 1500);
  }, [loadRecent]);

  useEffect(() => {
    return () => {
      if (recentTimerRef.current !== null) window.clearTimeout(recentTimerRef.current);
    };
  }, []);

  const onHome = currentRoute.kind === "home";
  useEffect(() => {
    if (onHome) void refreshHome();
  }, [onHome]);

  useEffect(() => {
    if (!pendingPick) return;
    clearPendingPick();
    const t = window.setTimeout(() => setStack([{ kind: "home" }, { kind: "player" }]), 0);
    return () => window.clearTimeout(t);
  }, [pendingPick]);

  useEffect(() => {
    warmCovers(home?.hisListened);
    warmCovers(home?.hisKeep);
    warmCovers(home?.ours.map((o) => o.song));
    warmCovers(home?.recent.map((r) => r.song));
  }, [home]);

  useEffect(() => {
    warmCovers(dailySongs);
    warmCovers(likedSongs);
    warmCovers(koreaItems.map((c) => c.song));
  }, [dailySongs, likedSongs, koreaItems]);

  const loggedIn = loaded && !expired;
  useEffect(() => {
    if (!loggedIn) return;
    let alive = true;
    void pageThrough("liked", () => alive, (all, total) => {
      setLikedSongs(all);
      setLikedTotal(total);
    });
    void loadDaily().then((d) => {
      if (alive && Array.isArray(d) && d.length > 0) {
        dailyLoadedRef.current = true;
        setDailySongs(d);
      }
    });
    void getList<PlaylistSummary[]>("/api/una-aure?op=lists").then((d) => {
      if (alive && Array.isArray(d)) {
        setUserPlaylists(d);
        setPlaylistsLoaded(true);
      }
    });
    void getList<{ period?: string; items?: ChartItem[] }>("/api/una-aure?op=korea").then((d) => {
      if (alive && d?.items) {
        setKoreaItems(d.items);
        setKoreaPeriod(chartDay(d.period ?? ""));
      }
    });
    void getList<{ singers?: SingerInfo[]; total?: number; hasMore?: boolean }>(
      "/api/una-aure?op=singers&from=0&size=50",
    ).then((d) => {
      if (alive && d?.singers) {
        setSingers(d.singers);
        setSingersTotal(d.total ?? d.singers.length);
        setSingersHasMore(Boolean(d.hasMore));
      }
    });
    return () => {
      alive = false;
    };
  }, [loggedIn]);

  const onLiked = baseRoute.kind === "liked";
  useEffect(() => {
    if (!loggedIn || !onLiked || likedAlbums !== null) return;
    let alive = true;
    void getList<AlbumInfo[]>("/api/una-aure?op=fav-albums").then((d) => {
      if (!alive) return;
      if (Array.isArray(d)) setLikedAlbums(d);
      setLikedAlbumsFailed(!Array.isArray(d));
    });
    return () => {
      alive = false;
    };
  }, [loggedIn, onLiked, likedAlbums]);

  useEffect(() => {
    const t0 = window.setTimeout(() => void loadRecent(), 0);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void loadRecent();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(t0);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [loggedIn, loadRecent]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (baseRoute.kind === "recent") {
        await loadRecent();
      } else if (baseRoute.kind === "daily") {
        if (dailyLoadedRef.current) {
          setLoadingSub(false);
          return;
        }
        const d = await loadDaily();
        if (!alive) return;
        if (Array.isArray(d) && d.length > 0) dailyLoadedRef.current = true;
        setDailySongs(Array.isArray(d) ? d : []);
        setDailyFailed(d === null);
        setLoadingSub(false);
      } else if (baseRoute.kind === "playlist") {
        const id = baseRoute.id;
        const seen = playlistSeen.get(id);
        const ok = await pageThrough(id, () => alive, (all, total) => {
          if (!seen || all.length >= Math.min(total, seen.length)) setSubSongs(all);
          setLoadingSub(false);
          if (all.length >= total) playlistSeen.set(id, all);
        });
        if (alive) {
          setLoadingSub(false);
          setSubFailed(!ok);
        }
      } else if (baseRoute.kind === "album") {
        const d = await getList<{ songs?: Song[] }>(`/api/una-aure?op=album&mid=${encodeURIComponent(baseRoute.mid)}`);
        if (!alive) return;
        setSubSongs(d?.songs || []);
        setSubFailed(d === null);
        setLoadingSub(false);
      }
    };
    void load().catch(() => alive && setLoadingSub(false));
    return () => {
      alive = false;
    };
  }, [baseRoute, loadRecent]);

  const groundAlbum =
    (current?.song ?? mergedRecent[0]?.song ?? home?.recent[0]?.song ?? likedSongs[0])?.album ?? "";
  useEffect(() => {
    let alive = true;
    void extractCoverPalette(groundAlbum ? `/api/una-aure?op=cover&id=${encodeURIComponent(groundAlbum)}` : "").then(
      (p) => {
        if (alive) setPalette(p);
      },
    );
    return () => {
      alive = false;
    };
  }, [groundAlbum]);

  useEffect(() => {
    let timers: number[] = [];
    const settle = () => {
      if (editingNow()) return;
      if (window.scrollY !== 0 || document.documentElement.scrollTop !== 0) window.scrollTo(0, 0);
    };
    const soon = () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers = [0, 150, 450, 900].map((ms) => window.setTimeout(settle, ms));
    };
    const viewport = window.visualViewport;
    document.addEventListener("focusout", soon);
    viewport?.addEventListener("resize", soon);
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      document.removeEventListener("focusout", soon);
      viewport?.removeEventListener("resize", soon);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t0 = window.setTimeout(() => {
      setToastText(toast.text);
      setToastFading(false);
    }, 0);
    const t1 = window.setTimeout(() => setToastFading(true), 1500);
    const t2 = window.setTimeout(() => setToastText(""), 1500 + TOAST_FADE_MS);
    return () => {
      window.clearTimeout(t0);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [toast]);

  const onPlayerPage = currentRoute.kind === "player" || currentRoute.kind === "lyrics";
  useEffect(() => {
    if (!onPlayerPage || current || !loaded) return;
    const t = window.setTimeout(
      () => setStack((s) => s.filter((r) => r.kind !== "player" && r.kind !== "lyrics")),
      0,
    );
    return () => window.clearTimeout(t);
  }, [onPlayerPage, current, loaded]);

  const handlePickSong = useCallback(
    (s: Song) => {
      una.pick(s);
      toPlayer();
      scheduleLoadRecent();
    },
    [toPlayer, scheduleLoadRecent],
  );

  const handlePlayAll = useCallback(
    (list: Song[]) => {
      if (list.length === 0) return;
      una.playAll(list);
      scheduleLoadRecent();
    },
    [scheduleLoadRecent],
  );

  const playNext = useCallback((s: Song) => una.nextUp(s), []);

  const handleToggleLike = useCallback(
    async (s: Song) => {
      const nextOn = !likedSet.has(s.mid);
      const seq = (likeSeq.current.get(s.mid) ?? 0) + 1;
      likeSeq.current.set(s.mid, seq);
      const apply = (on: boolean) => {
        setLikedSongs((prev) =>
          on ? [s, ...prev.filter((x) => x.mid !== s.mid)] : prev.filter((x) => x.mid !== s.mid),
        );
        setLikedTotal((t) => (t === null ? null : Math.max(0, t + (on ? 1 : -1))));
      };
      apply(nextOn);
      const r = await postJson("/api/una-aure", { action: "like", song: s, on: nextOn });
      if (r.ok || likeSeq.current.get(s.mid) !== seq) return;
      apply(!nextOn);
      showToast(r.error?.message || (nextOn ? "没收藏上，再点一次" : "没取消成，再点一次"));
    },
    [likedSet],
  );

  const handleToggleFollow = useCallback(async (sg: SingerInfo, nextOn: boolean): Promise<boolean> => {
    const seq = (followSeq.current.get(sg.mid) ?? 0) + 1;
    followSeq.current.set(sg.mid, seq);
    const apply = (on: boolean) => {
      setSingers((prev) =>
        on ? [sg, ...prev.filter((x) => x.mid !== sg.mid)] : prev.filter((x) => x.mid !== sg.mid),
      );
      setSingersTotal((t) => (t === null ? null : Math.max(0, t + (on ? 1 : -1))));
    };
    apply(nextOn);
    const r = await postJson("/api/una-aure", { action: "follow-singer", mid: sg.mid, on: nextOn });
    if (r.ok || followSeq.current.get(sg.mid) !== seq) return true;
    apply(!nextOn);
    showToast(r.error?.message || (nextOn ? "没关注上，再点一次" : "没取消成，再点一次"));
    return false;
  }, []);

  const handleAddNote = useCallback(
    async (mid: string, lines: NoteLine[], atPos: number, text: string): Promise<boolean> => {
      const stamp = lines.at(-1)?.at ?? atPos;
      const temp: NoteEntry = {
        id: -Date.now(),
        mid,
        stamp,
        lines,
        pos: atPos,
        author: "她",
        body: text,
        createdAt: nowMs(),
      };
      setDraftNotes((list) => [...list, temp]);
      const r = await postJson("/api/una-aure", { action: "note", mid, at: stamp, pos: atPos, text, lines });
      if (r.ok) await Promise.all([refreshLive(), refreshMarks(mid)]);
      else showToast("没留下，再写一次");
      setDraftNotes((list) => list.filter((n) => n.id !== temp.id));
      return r.ok;
    },
    [],
  );

  const handleImportFile = useCallback(async (file: File) => {
    try {
      const rows = JSON.parse(await file.text());
      const r = await postJson("/api/una-aure", { action: "import", rows });
      if (!r.ok) {
        showToast(r.error?.message || "没导入成");
        return;
      }
      showToast("已导入 QQ 音乐登录态");
      await Promise.all([refreshLive(), refreshHome()]);
    } catch {
      showToast("登录文件无效");
    }
  }, []);

  const recentSongs = useMemo(
    () => (mergedRecent.length > 0 ? mergedRecent : (home?.recent ?? [])).map((r) => r.song),
    [mergedRecent, home],
  );
  const openPlayer = useCallback(() => pushRoute({ kind: "player" }), [pushRoute]);
  const openArtist = useCallback(
    (sg: SingerInfo) => pushRoute({ kind: "artist", mid: sg.mid, name: sg.name }),
    [pushRoute],
  );
  const openAlbum = useCallback(
    (alb: { mid: string; name: string; artist?: string }) =>
      pushRoute({ kind: "album", mid: alb.mid, title: alb.name, artist: alb.artist }),
    [pushRoute],
  );
  const editSealed = useCallback(
    (t: ShareTicket) => setShareTarget({ song: t.song, pos: t.pos, lyrics: t.lyrics, sealed: t }),
    [],
  );

  const loadMoreSingers = useCallback(() => {
    if (loadingSingers || !singersHasMore) return;
    setLoadingSingers(true);
    void getList<{ singers?: SingerInfo[]; total?: number; hasMore?: boolean }>(
      `/api/una-aure?op=singers&from=${singers.length}&size=50`,
    )
      .then((d) => {
        if (d?.singers) {
          setSingers((prev) => [...prev, ...d.singers!]);
          setSingersTotal((t) => d.total ?? t);
          setSingersHasMore(Boolean(d.hasMore));
        }
      })
      .finally(() => setLoadingSingers(false));
  }, [loadingSingers, singersHasMore, singers.length]);

  const [sealedSongs, setSealedSongs] = useState<Song[] | null>(null);

  const searchIn = useCallback(
    (within: SearchWithin, only: UnaSearchKind = "song") => {
      if (within === "sealed") {
        setSealedSongs(null);
        void getList<ShareTicket[]>("/api/una-aure?op=sealed").then((d) =>
          setSealedSongs((d ?? []).map((t) => t.song)),
        );
      }
      if (within === "singers" && singersHasMore && !loadingSingers) {
        setLoadingSingers(true);
        void (async () => {
          let from = singers.length;
          for (;;) {
            const d = await getList<{ singers?: SingerInfo[]; total?: number; hasMore?: boolean }>(
              `/api/una-aure?op=singers&from=${from}&size=50`,
            );
            if (!d?.singers) break;
            const got = d.singers;
            setSingers((prev) => [...prev, ...got]);
            setSingersTotal((t) => d.total ?? t);
            setSingersHasMore(Boolean(d.hasMore));
            from += got.length;
            if (!d.hasMore || got.length === 0) break;
          }
          setLoadingSingers(false);
        })();
      }
      pushRoute({ kind: "search", only, within });
    },
    [pushRoute, singersHasMore, loadingSingers, singers.length],
  );

  const searchWithinKind = baseRoute.kind === "search" ? baseRoute.within : undefined;
  const searchPool = useMemo((): SearchPool | null | undefined => {
    switch (searchWithinKind) {
      case undefined:
        return undefined;
      case "recent":
        return { songs: recentSongs };
      case "liked":
        return { songs: likedSongs, albums: likedAlbums ?? [] };
      case "his-keep":
        return home ? { songs: home.hisKeep } : null;
      case "daily":
        return { songs: dailySongs };
      case "singers":
        return { singers };
      case "playlists-own":
        return { lists: userPlaylists.filter((p) => p.kind !== "fav") };
      case "playlists-fav":
        return { lists: userPlaylists.filter((p) => p.kind === "fav") };
      case "korea":
        return { songs: koreaItems.map((c) => c.song) };
      case "ours":
        return home ? { songs: home.ours.map((o) => o.song) } : null;
      case "his":
        return home ? { songs: home.hisListened } : null;
      case "sealed":
        return sealedSongs && { songs: sealedSongs };
    }
  }, [
    searchWithinKind,
    recentSongs,
    likedSongs,
    likedAlbums,
    home,
    dailySongs,
    singers,
    userPlaylists,
    koreaItems,
    sealedSongs,
  ]);

  const showMiniBar = Boolean(current) && !onPlayerPage && baseRoute.kind !== "settings";
  const currentMarks = current ? marks[current.song.mid] : undefined;
  const notes = useMemo(() => {
    if (!current) return [];
    return [...(currentMarks?.notes ?? []), ...draftNotes.filter((n) => n.mid === current.song.mid)];
  }, [currentMarks, draftNotes, current]);

  const rootStyle = useMemo(() => uaVars(night, "pink"), [night]);
  const listProps = {
    onBack: popRoute,
    onHome: goHome,
    onPick: handlePickSong,
    onPlayAll: handlePlayAll,
    onNextUp: playNext,
    onMore: setMenuSong,
  };

  return (
    <div
      className="ua-root"
      role="main"
      aria-label="Audimus"
      data-ua-night={night ? "" : undefined}
      style={rootStyle as CSSProperties}
    >
      <CoverBackdrop
        ground={night ? palette.night : palette.day}
        night={night}
        veil={onPlayerPage ? "player" : "list"}
        lotus={expired || baseRoute.kind === "settings"}
      />

      <div style={{ display: onPlayerPage ? "none" : "contents" }}>
        {baseRoute.kind === "home" && (
          <HomeView
            live={live}
            names={names}
            playingTitle={player.play && current ? current.song.title : null}
            home={home}
            recentLatest={mergedRecent[0]?.song}
            likedCount={likedTotal}
            playlistsCount={playlistsLoaded ? userPlaylists.length : null}
            singersCount={singersTotal}
            koreaPeriod={koreaPeriod}
            expired={expired}
            onOpenSettings={() => pushRoute({ kind: "settings" })}
            onNavigate={pushRoute}
            onImportFile={(f) => void handleImportFile(f)}
          />
        )}

        {baseRoute.kind === "recent" && (
          <TrackListView onSearch={() => searchIn("recent")} title="Recently" sub="最近播放" songs={recentSongs} {...listProps} />
        )}

        {baseRoute.kind === "liked" && (
          <LikedView
            tab={baseRoute.tab ?? "songs"}
            onTab={retab}
            sub={likedTotal !== null ? `我的收藏 · ${likedTotal}` : "我的收藏"}
            songs={likedSongs}
            albums={likedAlbums}
            albumsFailed={likedAlbumsFailed}
            onOpenAlbum={openAlbum}
            onSearch={(only) => searchIn("liked", only)}
            {...listProps}
          />
        )}

        {baseRoute.kind === "his-keep" && (
          <TrackListView
            onSearch={() => searchIn("his-keep")}
            title="Kept"
            sub={`${names.aiName}的收藏 · ${home?.hisKeep.length ?? 0}`}
            empty={`${names.aiName}还没收藏过歌`}
            songs={home?.hisKeep ?? []}
            loading={!home}
            {...listProps}
          />
        )}

        {baseRoute.kind === "daily" && (
          <TrackListView
            onSearch={() => searchIn("daily")}
            title="For You"
            sub="今日推荐"
            songs={dailySongs}
            loading={loadingSub}
            failed={dailyFailed && dailySongs.length === 0}
            {...listProps}
          />
        )}

        {baseRoute.kind === "singers" && (
          <FollowedSingersView
            singers={singers}
            total={singersTotal ?? singers.length}
            hasMore={singersHasMore}
            loading={loadingSingers}
            onLoadMore={loadMoreSingers}
            onBack={popRoute}
            onHome={goHome}
            onOpenArtist={openArtist}
            onSearch={() => searchIn("singers", "singer")}
          />
        )}

        {baseRoute.kind === "playlists" && (
          <PlaylistsView
            lists={userPlaylists}
            loading={!playlistsLoaded}
            tab={baseRoute.tab ?? "own"}
            onTab={retab}
            onBack={popRoute}
            onHome={goHome}
            onOpen={(pl) => pushRoute({ kind: "playlist", id: pl.id, title: pl.title })}
            onSearch={() => searchIn(baseRoute.tab === "fav" ? "playlists-fav" : "playlists-own", "playlist")}
          />
        )}

        {baseRoute.kind === "playlist" && (
          <TrackListView
            title="Playlist"
            sub={baseRoute.title}
            songs={subSongs}
            loading={loadingSub}
            failed={subFailed && subSongs.length === 0}
            {...listProps}
          />
        )}

        {baseRoute.kind === "korea" && (
          <TrackListView
            onSearch={() => searchIn("korea")}
            title="Korea Top"
            sub={`韩国榜${koreaPeriod ? ` · ${koreaPeriod}` : ""} · ${koreaItems.length} 首`}
            chartItems={koreaItems}
            {...listProps}
          />
        )}

        {baseRoute.kind === "ours" && (
          <TrackListView onSearch={() => searchIn("ours")} title="Echoes" sub="回声" oursItems={home?.ours ?? []} loading={!home} {...listProps} />
        )}

        {baseRoute.kind === "his" && (
          <TrackListView
            onSearch={() => searchIn("his")}
            title="Heard"
            sub={`${names.aiName}听过的`}
            empty={`${names.aiName}还没自己听过歌`}
            songs={home?.hisListened ?? []}
            loading={!home}
            {...listProps}
          />
        )}

        {baseRoute.kind === "sealed" && (
          <div className="ua-scroll">
            <SubTopBar title="Shares" sub="分享" onBack={popRoute} onHome={goHome} onSearch={() => searchIn("sealed")} />
            <div style={{ padding: "4px 26px 0" }}>
              <SealedList names={names} onEdit={editSealed} />
            </div>
          </div>
        )}

        {baseRoute.kind === "artist" && (
          <ArtistView
            mid={baseRoute.mid}
            initialName={baseRoute.name}
            onBack={popRoute}
            onHome={goHome}
            onPick={handlePickSong}
            onPlayAll={handlePlayAll}
            onOpenAlbum={openAlbum}
            onNextUp={playNext}
            onMore={setMenuSong}
            onToggleFollow={handleToggleFollow}
          />
        )}

        {baseRoute.kind === "album" && (
          <TrackListView
            title="Album"
            sub={baseRoute.artist ? `${baseRoute.title} · ${baseRoute.artist}` : baseRoute.title}
            songs={subSongs}
            loading={loadingSub}
            failed={subFailed && subSongs.length === 0}
            {...listProps}
          />
        )}

        {baseRoute.kind === "search" && (
          <SearchView
            {...(baseRoute.only ? { only: baseRoute.only } : {})}
            {...(searchPool !== undefined ? { pool: searchPool } : {})}
            onBack={popRoute}
            onHome={goHome}
            onPick={handlePickSong}
            onOpenArtist={openArtist}
            onOpenAlbum={openAlbum}
            onOpenPlaylist={(pl) => pushRoute({ kind: "playlist", id: pl.id, title: pl.title })}
            onNextUp={playNext}
            onMore={setMenuSong}
          />
        )}

        {baseRoute.kind === "stats" && (
          <StatsView
            onBack={popRoute}
            onHome={goHome}
            onPick={handlePickSong}
            onPlayAll={handlePlayAll}
            onNextUp={playNext}
            onMore={setMenuSong}
            onOpenArtist={openArtist}
            onOpenAlbum={openAlbum}
          />
        )}

        {baseRoute.kind === "settings" && (
          <SettingsView
            onBack={popRoute}
            onHome={goHome}
            onOpenDebug={() => pushRoute({ kind: "debug" })}
            onImportFile={handleImportFile}
            onLogout={onLogout}
          />
        )}

        {baseRoute.kind === "debug" && <DebugView onBack={popRoute} onHome={goHome} />}
      </div>

      {currentRoute.kind === "player" && current && (
        <PlayerView
          entry={current}
          names={names}
          playing={player.play}
          mode={player.mode}
          liked={likedSet.has(current.song.mid)}
          notes={notes}
          shares={currentMarks?.shares ?? 0}
          ear={live && live.player.queue[live.player.index]?.song.mid === current.song.mid ? live.ear : null}
          onBack={popRoute}
          onHome={goHome}
          onOpenLyrics={() => pushRoute({ kind: "lyrics" })}
          onOpenNotes={() => pushRoute({ kind: "lyrics", pick: true })}
          onJumpNote={(stamp) => pushRoute({ kind: "lyrics", focusAt: stamp })}
          onToggleLike={() => void handleToggleLike(current.song)}
          onSeek={una.seek}
          onPrev={una.prev}
          onTogglePlay={una.toggle}
          onNext={una.next}
          onChangeMode={(m: PlayMode) => una.mode(m)}
          onOpenShare={() => setShareTarget({ song: current.song, pos: 0, lyrics: [] })}
          onOpenQueue={() => setQueueOpen(true)}
          onOpenArtist={
            current.song.singerMid
              ? () => pushRoute({ kind: "artist", mid: current.song.singerMid!, name: current.song.artist })
              : undefined
          }
        />
      )}

      {currentRoute.kind === "lyrics" && current && (
        <LyricsView
          key={currentRoute.focusAt ?? "now"}
          entry={current}
          names={names}
          playing={player.play}
          notes={notes}
          picking={Boolean(currentRoute.pick)}
          {...(currentRoute.focusAt !== undefined ? { focusAt: currentRoute.focusAt } : {})}
          onBack={popRoute}
          onHome={goHome}
          onSeek={una.seek}
          onTogglePlay={una.toggle}
          onAddNote={(lines, atPos, text) => handleAddNote(current.song.mid, lines, atPos, text)}
          onOpenNotes={() => setNotesOpen(true)}
        />
      )}

      {showMiniBar && current && (
        <MiniBar
          entry={current}
          playing={player.play}
          onOpen={openPlayer}
          onPrev={una.prev}
          onToggle={una.toggle}
          onNext={una.next}
        />
      )}

      {toastText && (
        <div
          role="status"
          style={{
            ...UA_GLASS,
            position: "fixed",
            left: "50%",
            top: `calc(${TOP_KEYS_TOP} + ${TOAST_BELOW_KEYS}px)`,
            transform: "translateX(-50%)",
            maxWidth: "calc(100% - 120px)",
            boxSizing: "border-box",
            padding: "5px 12px",
            borderRadius: 999,
            font: "12px/1.4 var(--font-song)",
            color: "var(--ua-ink)",
            textAlign: "center",
            zIndex: 75,
            pointerEvents: "none",
            opacity: toastFading ? 0 : 1,
            transition: `opacity ${TOAST_FADE_MS}ms ease`,
          }}
        >
          {toastText}
        </div>
      )}

      {queueOpen && (
        <QueueSheet
          queue={player.queue}
          currentIndex={player.index}
          playing={player.play}
          flash={flash}
          onClose={() => setQueueOpen(false)}
          onJump={(key) => una.jump(key)}
          onReorder={(from, to) => una.reorder(from, to)}
          onRemove={(key) => una.remove(key)}
          onNextUp={(entry: Entry) => una.nextUp(entry.song)}
          onClear={() => una.clear()}
        />
      )}

      {notesOpen && current && (
        <NotesSheet
          notes={notes}
          lines={lyricLines(current.lyrics, current.song.title, current.song.artist)}
          names={names}
          onClose={() => setNotesOpen(false)}
          onPick={(stamp) =>
            setStack((st) => {
              const top = st[st.length - 1];
              return top?.kind === "lyrics"
                ? [...st.slice(0, -1), { ...top, focusAt: stamp }]
                : [...st, { kind: "lyrics", focusAt: stamp }];
            })
          }
        />
      )}

      {shareTarget && (
        <ShareSheet
          target={shareTarget}
          names={names}
          onClose={() => setShareTarget(null)}
          onDone={(kind) => {
            if (kind === "sent") void refreshMarks(shareTarget.song.mid);
            if (kind === "scheduled") showToast(`到点寄给${names.aiName}`);
            if (kind === "edited" || kind === "gone") window.dispatchEvent(new Event(SEALED_CHANGED));
          }}
        />
      )}

      {menuSong && (
        <SongMenuSheet
          song={menuSong}
          liked={likedSet.has(menuSong.mid)}
          onClose={() => setMenuSong(null)}
          onLike={() => void handleToggleLike(menuSong)}
          onNextUp={() => playNext(menuSong)}
          onQueue={() => {
            una.queue(menuSong);
            if (player.queue.some((e) => e.song.mid === menuSong.mid)) setQueueOpen(true);
          }}
          onShare={() => setShareTarget({ song: menuSong, pos: 0, lyrics: [] })}
          onArtist={
            menuSong.singerMid
              ? () => pushRoute({ kind: "artist", mid: menuSong.singerMid!, name: menuSong.artist })
              : undefined
          }
          onAlbum={
            menuSong.album
              ? () =>
                  pushRoute({
                    kind: "album",
                    mid: menuSong.album,
                    title: menuSong.albumName || menuSong.title,
                    artist: menuSong.artist,
                  })
              : undefined
          }
        />
      )}
    </div>
  );
}

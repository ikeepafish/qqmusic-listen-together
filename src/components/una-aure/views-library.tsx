import { memo, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PillPick } from "../ui/pill-pick.tsx";
import { SearchKey, searchOnEnter, useSearchKey } from "../ui/search-key.tsx";
import { titleType } from "../ui/title-type.ts";
import type {
  AlbumInfo,
  ChartItem,
  DisplayNames,
  HomeState,
  LiveState,
  OursItem,
  PlaylistSummary,
  SingerInfo,
  Song,
  StatsData,
  StatsGroup,
  StatsItem,
  StatsRange,
} from "../../lib/una-aure/types.ts";
import { UA, UA_GLASS, UA_PILL, UA_ROW_ICON, UA_ROW_KEY } from "./look.ts";
import { Mid } from "./mid-text.tsx";
import { searchWithin, type SearchPool } from "./search-within.ts";
import { HomeTopKeys, LeftKeys, NightKey, TOP_KEYS_TOP, TopKeys } from "./top-keys.tsx";
import {
  BookmarkHeartIcon,
  ChevronRightIcon,
  ClockIcon,
  DailyIcon,
  DiscIcon,
  EnvelopeIcon,
  HeartIcon,
  MoreDotsIcon,
  NextUpIcon,
  NoteBubblesIcon,
  PlayIcon,
  RiseIcon,
  SingerIcon,
  SmallHeadphonesIcon,
  StatsIcon,
} from "./una-icons.tsx";

const PILL_FONT = "13px/1 var(--font-song)";
const TEXT_RISE = 0.7;
const STATS_WORD_DOWN: CSSProperties = { transform: "translateY(1.63px)" };

const SingerChevron = () => (
  <span style={{ flex: "none", display: "flex", transform: `translateY(-${TEXT_RISE}px)` }}>
    <ChevronRightIcon size={14} color={UA.tag} />
  </span>
);

function EmptyNote({ text }: { text: string }) {
  return (
    <div style={{ padding: "28px 0 0", textAlign: "center", font: "11px/1.4 var(--font-wenkai)", color: UA.soft }}>
      {text}
    </div>
  );
}

function coverS(album: string): string {
  return album ? `/api/una-aure?op=cover&size=s&id=${encodeURIComponent(album)}` : "";
}

const warmed = new Set<string>();
export function warmCovers(songs: readonly Song[] | undefined, n = 10): void {
  if (!songs || typeof window === "undefined") return;
  for (const song of songs.slice(0, n)) {
    const url = coverS(song.album);
    if (!url || warmed.has(url)) continue;
    warmed.add(url);
    const img = new Image();
    img.decoding = "async";
    img.src = url;
  }
}

function singerS(mid: string): string {
  return `/api/una-aure?op=cover&type=singer&size=s&id=${encodeURIComponent(mid)}`;
}

const IMG_FILL: CSSProperties = { width: "100%", height: "100%", objectFit: "cover", display: "block" };

export function CoverImg({ src, referrer }: { src: string; referrer?: boolean }) {
  const [tries, setTries] = useState(0);
  if (!src) return null;
  const url = tries === 0 ? src : `${src}${src.includes("?") ? "&" : "?"}r=${tries}`;
  return (
    <img
      key={url}
      src={url}
      alt=""
      decoding="async"
      {...(referrer ? { referrerPolicy: "no-referrer" as const } : {})}
      onError={() => {
        if (tries < 2) window.setTimeout(() => setTries((n) => n + 1), 800 * (tries + 1));
      }}
      style={IMG_FILL}
    />
  );
}

function PlayAllButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="ua-water" onClick={onClick} style={{ height: 32, gap: 5, paddingLeft: 12 }}>
      <span style={{ display: "flex", marginLeft: 1 }}>
        <PlayIcon size={15} color={UA.ink} />
      </span>
      <span>全部播放</span>
    </button>
  );
}

function RowKeys({
  song,
  onNextUp,
  onMore,
}: {
  song: Song;
  onNextUp?: (song: Song) => void;
  onMore: (song: Song) => void;
}) {
  return (
    <span style={{ flex: "none", display: "flex", alignItems: "center", marginRight: -6 }}>
      {onNextUp && (
        <button type="button" aria-label={`下一首播放 ${song.title}`} onClick={() => onNextUp(song)} style={UA_ROW_KEY}>
          <NextUpIcon size={UA_ROW_ICON} color={UA.soft} />
        </button>
      )}
      <button type="button" aria-label={`${song.title} 更多`} onClick={() => onMore(song)} style={UA_ROW_KEY}>
        <MoreDotsIcon size={UA_ROW_ICON} color={UA.soft} />
      </button>
    </span>
  );
}

export type UnaRoute =
  | { kind: "home" }
  | { kind: "player" }
  | { kind: "lyrics"; pick?: boolean; focusAt?: number }
  | { kind: "recent" }
  | { kind: "liked"; tab?: LikedTab }
  | { kind: "his-keep" }
  | { kind: "daily" }
  | { kind: "playlists"; tab?: PlaylistsTab }
  | { kind: "singers" }
  | { kind: "playlist"; id: string; title: string }
  | { kind: "korea" }
  | { kind: "ours" }
  | { kind: "his" }
  | { kind: "artist"; mid: string; name?: string }
  | { kind: "album"; mid: string; title: string; artist?: string }
  | { kind: "search"; only?: UnaSearchKind; within?: SearchWithin }
  | { kind: "stats" }
  | { kind: "sealed" }
  | { kind: "settings" }
  | { kind: "debug" };

export function SubTopBar({
  title,
  sub,
  onBack,
  onHome,
  onSearch,
}: {
  title: string;
  sub?: string;
  onBack: () => void;
  onHome?: () => void;
  onSearch?: () => void;
}) {
  return (
    <div style={{ position: "relative", padding: "calc(8px + env(safe-area-inset-top)) 16px 10px", flex: "none" }}>
      <TopKeys
        level="second"
        onBack={onBack}
        {...(onHome ? { onHome } : {})}
        {...(onSearch ? { onSearch } : {})}
      />
      <div style={{ textAlign: "center", paddingTop: 6, paddingLeft: 48, paddingRight: 48, minHeight: 82 }}>
        <h1 style={{ margin: 0, padding: "0 32px", ...titleType("sub"), color: UA.ink }}>{title}</h1>
        {sub && <div style={{ marginTop: 10, fontSize: 10.5, lineHeight: 1.9, color: UA.soft }}>{sub}</div>}
      </div>
    </div>
  );
}

const HOME_GAP = 22;

export function HomeView({
  live,
  names,
  playingTitle,
  home,
  recentLatest,
  likedCount,
  playlistsCount,
  singersCount,
  koreaPeriod,
  expired,
  onOpenSettings,
  onNavigate,
  onImportFile,
}: {
  live: LiveState | null;
  names: DisplayNames;
  playingTitle: string | null;
  home: HomeState | null;
  recentLatest: Song | undefined;
  likedCount: number | null;
  playlistsCount: number | null;
  singersCount: number | null;
  koreaPeriod: string;
  expired: boolean;
  onOpenSettings: () => void;
  onNavigate: (r: UnaRoute) => void;
  onImportFile: (file: File) => void;
}) {
  const latest = recentLatest ?? home?.recent[0]?.song;
  const count = (n: number | undefined) => (n === undefined ? "" : String(n));
  const icon = { size: 18, color: UA.ink };
  const rows: {
    key: string;
    icon: ReactNode;
    label: string;
    right: string;
    route: UnaRoute;
    truncateRight?: boolean;
  }[] = [
    {
      key: "recent",
      icon: <ClockIcon {...icon} />,
      label: "最近播放",
      right: latest ? `${latest.title} · ${latest.artist}` : count(home?.recent.length),
      route: { kind: "recent" },
      truncateRight: Boolean(latest),
    },
    {
      key: "liked",
      icon: <HeartIcon {...icon} scale={0.82} />,
      label: "我的收藏",
      right: likedCount !== null ? String(likedCount) : "",
      route: { kind: "liked" },
    },
    { key: "daily", icon: <DailyIcon {...icon} />, label: "今日推荐", right: "30", route: { kind: "daily" } },
    {
      key: "playlists",
      icon: <DiscIcon {...icon} />,
      label: "歌单",
      right: playlistsCount !== null ? String(playlistsCount) : "",
      route: { kind: "playlists" },
    },
    {
      key: "singers",
      icon: <SingerIcon {...icon} />,
      label: "关注歌手",
      right: singersCount !== null ? String(singersCount) : "",
      route: { kind: "singers" },
    },
    { key: "korea", icon: <RiseIcon {...icon} />, label: "韩国榜", right: koreaPeriod, route: { kind: "korea" } },
    { key: "ours", icon: <NoteBubblesIcon {...icon} />, label: "回声", right: count(home?.ours.length), route: { kind: "ours" } },
    { key: "sealed", icon: <EnvelopeIcon {...icon} />, label: "分享", right: count(home?.sealed), route: { kind: "sealed" } },
    {
      key: "his",
      icon: <SmallHeadphonesIcon {...icon} />,
      label: `${names.aiName}听过的`,
      right: count(home?.hisListened.length),
      route: { kind: "his" },
    },
    {
      key: "his-keep",
      icon: <BookmarkHeartIcon {...icon} />,
      label: `${names.aiName}的收藏`,
      right: count(home?.hisKeep.length),
      route: { kind: "his-keep" },
    },
    { key: "stats", icon: <StatsIcon {...icon} />, label: "听歌详情", right: home ? `${home.statsHours}h` : "", route: { kind: "stats" } },
  ];

  const needLogin = expired;
  const together = Boolean(live?.together) && playingTitle !== null;
  const hisListening = live?.hisListening ?? null;

  return (
    <div
      className="ua-scroll"
      style={{
        display: "flex",
        flexDirection: "column",
        paddingBottom: `calc(${20 + 62}px + env(safe-area-inset-bottom))`,
      }}
    >
      <div style={{ flex: "none", position: "relative", padding: "calc(8px + env(safe-area-inset-top)) 16px 0" }}>
        <HomeTopKeys onOpenSettings={onOpenSettings} onSearch={() => onNavigate({ kind: "search" })} />
        <div style={{ position: "relative", textAlign: "center", paddingTop: 6 }}>
          <h1 style={{ margin: 0, ...titleType("sub"), color: UA.ink }}>Audimus</h1>
          {(together || hisListening) && (
            <div
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: "100%",
                marginTop: 1,
                fontSize: 10.5,
                lineHeight: "20px",
                whiteSpace: "nowrap",
                overflow: "hidden",
                color: UA.soft,
                display: "flex",
                justifyContent: "center",
                gap: 14,
              }}
            >
              {together && (
                <span>
                  <span style={{ color: UA.ink }}>一起听</span>
                  <span style={{ color: UA.tag, margin: "0 5px" }}>·</span>
                  <Mid>{playingTitle}</Mid>
                </span>
              )}
              {hisListening && (
                <span>
                  {names.aiName}在听
                  <span style={{ color: UA.tag, margin: "0 5px" }}>·</span>
                  <Mid>{hisListening.title}</Mid>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div style={{ margin: "auto 0", padding: "16px 26px", display: "flex", flexDirection: "column" }}>
        {rows.map((row) => (
          <button
            key={row.key}
            type="button"
            onClick={() => onNavigate(row.route)}
            style={{
              height: 54,
              border: 0,
              background: "none",
              padding: 0,
              display: "flex",
              alignItems: "center",
              gap: 16,
              color: UA.ink,
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            <span style={{ flex: "none", display: "flex" }}>{row.icon}</span>
            <span style={{ flex: row.truncateRight ? "none" : 1, fontSize: 15 }}>{row.label}</span>
            {row.right && (
              <span
                style={{
                  flex: row.truncateRight ? 1 : "none",
                  minWidth: 0,
                  textAlign: "right",
                  fontFamily: "var(--font-song)",
                  fontSize: 12.5,
                  transform: "translateY(0.7px)",
                  color: UA.soft,
                  overflow: "hidden",
                  display: "-webkit-box",
                  WebkitLineClamp: 1,
                  WebkitBoxOrient: "vertical",
                  wordBreak: "break-all",
                }}
              >
                <Mid>{row.right}</Mid>
              </span>
            )}
            <span style={{ flex: "none", marginLeft: -4, display: "flex", transform: `translateY(-${TEXT_RISE}px)` }}>
              <ChevronRightIcon size={14} color={UA.tag} />
            </span>
          </button>
        ))}

        {needLogin && (
          <div style={{ marginTop: 18, display: "flex", justifyContent: "center" }}>
            <label className="ua-water" style={{ cursor: "pointer" }}>
              导入 QQ 音乐登录态
              <input
                type="file"
                accept=".json,.txt"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportFile(f);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
}

const ROWS_FIRST = 60;
const ROWS_MORE = 80;
const PANE: CSSProperties = { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" };
const paneOn = (on: boolean): CSSProperties => (on ? PANE : { display: "none" });

export const TrackListView = memo(function TrackListView({
  title,
  sub,
  empty,
  songs,
  chartItems,
  oursItems,
  loading,
  failed,
  onBack,
  onHome,
  onPick,
  onPlayAll,
  onNextUp,
  onMore,
  bare,
  onSearch,
}: {
  title: string;
  onSearch?: () => void;
  bare?: boolean;
  failed?: boolean;
  sub?: string;
  empty?: string;
  songs?: Song[];
  chartItems?: ChartItem[];
  oursItems?: OursItem[];
  loading?: boolean;
  onBack: () => void;
  onHome?: () => void;
  onPick: (song: Song) => void;
  onPlayAll?: (list: Song[]) => void;
  onNextUp?: (song: Song) => void;
  onMore: (song: Song) => void;
}) {
  const list: { song: Song; rank?: ChartItem; tags?: readonly string[] }[] = chartItems
    ? chartItems.map((c) => ({ song: c.song, rank: c }))
    : oursItems
      ? oursItems.map((o) => ({ song: o.song, tags: o.tags }))
      : (songs || []).map((s) => ({ song: s }));

  const [shown, setShown] = useState(ROWS_FIRST);
  const more = useRef<HTMLDivElement | null>(null);
  const hasMore = list.length > shown;

  useEffect(() => {
    const el = more.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver(
      (hits) => {
        if (hits.some((h) => h.isIntersecting)) setShown((n) => n + ROWS_MORE);
      },
      { root: el.closest(".ua-scroll"), rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, shown]);

  return (
    <div style={bare ? PANE : { display: "flex", flexDirection: "column", height: "100%" }}>
      {!bare && (
        <SubTopBar
          title={title}
          sub={sub}
          onBack={onBack}
          {...(onHome ? { onHome } : {})}
          {...(onSearch ? { onSearch } : {})}
        />
      )}
      <div className="ua-scroll" style={{ padding: "0 26px calc(104px + env(safe-area-inset-bottom))" }}>
        {onPlayAll && list.length > 0 && (
          <div style={{ marginTop: 6, marginBottom: 8, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <PlayAllButton onClick={() => onPlayAll(list.map((x) => x.song))} />
            <span style={{ fontFamily: "var(--font-latin)", fontSize: 12, color: UA.soft }}>{list.length}</span>
          </div>
        )}
        {loading && <div style={{ padding: "24px 0", textAlign: "center", fontSize: 13, color: UA.soft }}>…</div>}
        {!loading && failed && list.length === 0 && <EmptyNote text="没取到，退出去再进来试试" />}
        {!loading && !failed && list.length === 0 && empty && <EmptyNote text={empty} />}
        <div style={{ display: "flex", flexDirection: "column" }}>
          {list.slice(0, shown).map(({ song, rank, tags }, idx) => {
            const coverUrl = coverS(song.album);
            const tagLine = tags && tags.length > 0 ? tags.join(" · ") : "";
            return (
              <div key={`${song.mid}-${idx}`} style={{ height: tagLine ? 68 : 64, display: "flex", alignItems: "center", gap: 13 }}>
                {rank && (
                  <div style={{ width: 20, textAlign: "center", flex: "none" }}>
                    <div style={{ fontSize: 14, lineHeight: 1, color: UA.soft }}>{rank.rank}</div>
                    <div
                      style={{
                        fontSize: 9,
                        lineHeight: 1,
                        marginTop: 4,
                        color: rank.rankType === 1 || rank.rankType === 4 ? UA.ink : UA.tag,
                      }}
                    >
                      {rank.rankType === 1
                        ? `▲${rank.rankValue}`
                        : rank.rankType === 2
                          ? `▼${rank.rankValue}`
                          : rank.rankType === 4
                            ? "NEW"
                            : "–"}
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onPick(song)}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    height: "100%",
                    border: 0,
                    background: "none",
                    padding: 0,
                    display: "flex",
                    alignItems: "center",
                    gap: 13,
                    textAlign: "left",
                    color: UA.ink,
                    cursor: "pointer",
                  }}
                >
                  <div style={{ width: 50, height: 50, borderRadius: 4, flex: "none", background: UA.coverPh, overflow: "hidden" }}>
                    <CoverImg src={coverUrl} />
                  </div>
                  <div
                    style={
                      tagLine
                        ? { flex: 1, minWidth: 0, height: 50, display: "flex", flexDirection: "column", justifyContent: "space-between" }
                        : { flex: 1, minWidth: 0 }
                    }
                  >
                    <div
                      style={{
                        fontSize: 15,
                        lineHeight: tagLine ? "18px" : 1.35,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        display: "-webkit-box",
                        WebkitLineClamp: 1,
                        WebkitBoxOrient: "vertical",
                      }}
                    >
                      {song.title}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        lineHeight: tagLine ? "15px" : 1.5,
                        color: UA.soft,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        display: "-webkit-box",
                        WebkitLineClamp: 1,
                        WebkitBoxOrient: "vertical",
                      }}
                    >
                      {song.artist}
                    </div>
                    {tagLine && (
                      <div
                        style={{
                          fontSize: 11,
                          lineHeight: "13px",
                          letterSpacing: ".04em",
                          color: UA.tag,
                          overflow: "hidden",
                          display: "-webkit-box",
                          WebkitLineClamp: 1,
                          WebkitBoxOrient: "vertical",
                          wordBreak: "break-all",
                        }}
                      >
                        {tagLine}
                      </div>
                    )}
                  </div>
                </button>
                <RowKeys song={song} onNextUp={onNextUp} onMore={onMore} />
              </div>
            );
          })}
          {hasMore && <div ref={more} aria-hidden style={{ height: 1 }} />}
        </div>
      </div>
    </div>
  );
});

function TabbedPage<T extends string>({
  title,
  sub,
  label,
  tabs,
  tab,
  onTab,
  onBack,
  onHome,
  onSearch,
  children,
}: {
  title: string;
  sub?: string;
  onSearch?: () => void;
  label: string;
  tabs: readonly { value: T; label: string }[];
  tab: T;
  onTab: (tab: T) => void;
  onBack: () => void;
  onHome?: () => void;
  children: ReactNode;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <SubTopBar
        title={title}
        sub={sub}
        onBack={onBack}
        {...(onHome ? { onHome } : {})}
        {...(onSearch ? { onSearch } : {})}
      />
      <div style={{ flex: "none", display: "flex", padding: "0 26px 10px" }}>
        <PillPick label={label} options={tabs} value={tab} onPick={onTab} font={PILL_FONT} skin={UA_PILL} />
      </div>
      {children}
    </div>
  );
}

function AlbumRow({ album, onOpen }: { album: AlbumInfo; onOpen: (a: AlbumInfo) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(album)}
      style={{
        width: "100%",
        height: 62,
        border: 0,
        background: "none",
        padding: 0,
        display: "flex",
        alignItems: "center",
        gap: 13,
        textAlign: "left",
        color: UA.ink,
        cursor: "pointer",
      }}
    >
      <div style={{ width: 48, height: 48, flex: "none", background: UA.coverPh, overflow: "hidden" }}>
        <CoverImg src={coverS(album.mid)} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: 15,
            overflow: "hidden",
            display: "-webkit-box",
            WebkitLineClamp: 1,
            WebkitBoxOrient: "vertical",
            wordBreak: "break-all",
          }}
        >
          {album.name}
        </div>
        <div style={{ fontSize: 12, color: UA.soft }}>{album.artist}</div>
      </div>
      <ChevronRightIcon size={14} color={UA.tag} />
    </button>
  );
}

export type LikedTab = "songs" | "albums";

export function LikedView({
  tab,
  onTab,
  sub,
  songs,
  albums,
  albumsFailed,
  onOpenAlbum,
  onSearch,
  ...listProps
}: {
  onSearch: (kind: UnaSearchKind) => void;
  tab: LikedTab;
  onTab: (tab: LikedTab) => void;
  sub: string;
  songs: Song[];
  albums: AlbumInfo[] | null;
  albumsFailed: boolean;
  onOpenAlbum: (a: AlbumInfo) => void;
  onBack: () => void;
  onHome?: () => void;
  onPick: (song: Song) => void;
  onPlayAll: (list: Song[]) => void;
  onNextUp: (song: Song) => void;
  onMore: (song: Song) => void;
}) {
  return (
    <TabbedPage
      title="Loved"
      sub={sub}
      onSearch={() => onSearch(tab === "albums" ? "album" : "song")}
      label="歌曲还是专辑"
      tabs={[
        { value: "songs", label: "歌曲" },
        { value: "albums", label: "专辑" },
      ]}
      tab={tab}
      onTab={onTab}
      onBack={listProps.onBack}
      {...(listProps.onHome ? { onHome: listProps.onHome } : {})}
    >
      <div style={paneOn(tab === "songs")}>
        <TrackListView bare title="Loved" songs={songs} {...listProps} />
      </div>
      <div style={paneOn(tab === "albums")}>
        <div className="ua-scroll" style={{ padding: "0 26px calc(104px + env(safe-area-inset-bottom))" }}>
          {albums === null && !albumsFailed && (
            <div style={{ padding: "24px 0", textAlign: "center", fontSize: 13, color: UA.soft }}>…</div>
          )}
          {albums === null && albumsFailed && <EmptyNote text="没取到，退出去再进来试试" />}
          {albums !== null && albums.length === 0 && <EmptyNote text="还没收藏专辑" />}
          {albums?.map((a) => <AlbumRow key={a.mid} album={a} onOpen={onOpenAlbum} />)}
        </div>
      </div>
    </TabbedPage>
  );
}

export type PlaylistsTab = "own" | "fav";

export function PlaylistsView({
  lists,
  loading,
  tab,
  onTab,
  onBack,
  onHome,
  onOpen,
  onSearch,
}: {
  onSearch: () => void;
  lists: PlaylistSummary[];
  loading: boolean;
  tab: PlaylistsTab;
  onTab: (tab: PlaylistsTab) => void;
  onBack: () => void;
  onHome?: () => void;
  onOpen: (p: PlaylistSummary) => void;
}) {
  const groups = [
    { key: "own" as const, items: lists.filter((p) => p.kind !== "fav"), empty: "还没有自建歌单" },
    { key: "fav" as const, items: lists.filter((p) => p.kind === "fav"), empty: "还没收藏歌单" },
  ];

  return (
    <TabbedPage
      title="Playlists"
      sub={`歌单 · ${lists.length}`}
      label="自建还是收藏"
      tabs={[
        { value: "own", label: "自建歌单" },
        { value: "fav", label: "收藏歌单" },
      ]}
      tab={tab}
      onTab={onTab}
      onBack={onBack}
      {...(onHome ? { onHome } : {})}
      onSearch={onSearch}
    >
      {groups.map((g) => (
        <div key={g.key} style={paneOn(tab === g.key)}>
          <div className="ua-scroll" style={{ padding: "0 26px calc(104px + env(safe-area-inset-bottom))" }}>
            {loading && <div style={{ padding: "24px 0", textAlign: "center", fontSize: 13, color: UA.soft }}>…</div>}
            {!loading && g.items.length === 0 && <EmptyNote text={g.empty} />}
            {g.items.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onOpen(p)}
                style={{
                  width: "100%",
                  height: 72,
                  border: 0,
                  background: "none",
                  padding: 0,
                  display: "flex",
                  alignItems: "center",
                  gap: 13,
                  color: UA.ink,
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                <div style={{ width: 56, height: 56, flex: "none", background: UA.coverPh, overflow: "hidden" }}>
                  {p.cover && <CoverImg src={p.cover} referrer />}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 15,
                      lineHeight: 1.35,
                      overflow: "hidden",
                      display: "-webkit-box",
                      WebkitLineClamp: 1,
                      WebkitBoxOrient: "vertical",
                      wordBreak: "break-all",
                    }}
                  >
                    {p.title}
                  </div>
                  <div style={{ fontSize: 12, lineHeight: 1.5, color: UA.soft }}>{p.count} 首</div>
                </div>
                <span style={{ flex: "none", display: "flex" }}>
                  <ChevronRightIcon size={14} color={UA.tag} />
                </span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </TabbedPage>
  );
}

export function FollowedSingersView({
  singers,
  total,
  hasMore,
  loading,
  onLoadMore,
  onBack,
  onHome,
  onOpenArtist,
  onSearch,
}: {
  onSearch: () => void;
  singers: SingerInfo[];
  total: number;
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
  onBack: () => void;
  onHome?: () => void;
  onOpenArtist: (s: SingerInfo) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <SubTopBar
        title="Artists"
        sub={total > 0 ? `关注的歌手 · ${total}` : "关注的歌手"}
        onBack={onBack}
        {...(onHome ? { onHome } : {})}
        onSearch={onSearch}
      />
      <div className="ua-scroll" style={{ padding: "8px 26px calc(104px + env(safe-area-inset-bottom))" }}>
        {singers.map((sg) => (
          <button
            key={sg.mid}
            type="button"
            onClick={() => onOpenArtist(sg)}
            style={{
              width: "100%",
              height: 64,
              border: 0,
              background: "none",
              padding: 0,
              display: "flex",
              alignItems: "center",
              gap: 14,
              color: UA.ink,
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            <div style={{ width: 48, height: 48, flex: "none", background: UA.coverPh, overflow: "hidden" }}>
              <CoverImg src={singerS(sg.mid)} />
            </div>
            <div
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: 15,
                overflow: "hidden",
                display: "-webkit-box",
                WebkitLineClamp: 1,
                WebkitBoxOrient: "vertical",
                wordBreak: "break-all",
              }}
            >
              {sg.name}
            </div>
            <ChevronRightIcon size={14} color={UA.tag} />
          </button>
        ))}
        {hasMore && (
          <div style={{ padding: "14px 0", display: "flex", justifyContent: "center" }}>
            <button type="button" className="ua-water" disabled={loading} onClick={onLoadMore}>
              {loading ? "…" : "加载更多"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const singerSeen = new Map<
  string,
  { name: string; following: boolean; albums: AlbumInfo[]; songs: Song[]; totalSongs: number }
>();

export function ArtistView({
  mid,
  initialName,
  onBack,
  onHome,
  onPick,
  onPlayAll,
  onOpenAlbum,
  onNextUp,
  onMore,
  onToggleFollow,
}: {
  mid: string;
  initialName?: string;
  onBack: () => void;
  onHome?: () => void;
  onPick: (song: Song) => void;
  onPlayAll: (songs: Song[]) => void;
  onOpenAlbum: (alb: AlbumInfo) => void;
  onNextUp?: (song: Song) => void;
  onMore: (song: Song) => void;
  onToggleFollow?: (singer: SingerInfo, on: boolean) => Promise<boolean>;
}) {
  const [seen] = useState(() => singerSeen.get(mid));
  const [tab, setTab] = useState<"songs" | "albums">("songs");
  const [order, setOrder] = useState<"hot" | "new">("hot");
  const [name, setName] = useState(seen?.name || initialName || "");
  const [following, setFollowing] = useState(seen?.following ?? false);
  const [songs, setSongs] = useState<Song[]>(seen?.songs ?? []);
  const [totalSongs, setTotalSongs] = useState(seen?.totalSongs ?? 0);
  const [albums, setAlbums] = useState<AlbumInfo[]>(seen?.albums ?? []);
  const [loading, setLoading] = useState(!seen);
  const [failed, setFailed] = useState(false);
  const [shownOrder, setShownOrder] = useState<"hot" | "new" | null>(seen ? "hot" : null);
  const orderRef = useRef(order);
  const followSeqRef = useRef(0);

  useEffect(() => {
    orderRef.current = order;
  }, [order]);

  useEffect(() => {
    followSeqRef.current = 0;
    let alive = true;
    const run = async () => {
      const r = await window.fetch(`/api/una-aure?op=singer&mid=${encodeURIComponent(mid)}&order=hot`);
      if (!r.ok) throw Error("singer");
      const d = (await r.json()) as {
        info?: SingerInfo;
        songs?: Song[];
        totalSongs?: number;
        albums?: AlbumInfo[];
        following?: boolean;
      };
      const touched = followSeqRef.current > 0;
      const prev = singerSeen.get(mid);
      singerSeen.set(mid, {
        name: d.info?.name || prev?.name || "",
        following: touched && prev ? prev.following : Boolean(d.following),
        albums: d.albums || [],
        songs: d.songs || [],
        totalSongs: d.totalSongs || (d.songs || []).length,
      });
      if (!alive) return;
      if (d.info?.name) setName(d.info.name);
      if (!touched) setFollowing(Boolean(d.following));
      setAlbums(d.albums || []);
      if (orderRef.current === "hot") {
        setSongs(d.songs || []);
        setTotalSongs(d.totalSongs || (d.songs || []).length);
        setShownOrder("hot");
      }
      setLoading(false);
    };
    void run().catch(() => {
      if (alive) {
        setLoading(false);
        setFailed(true);
      }
    });
    return () => {
      alive = false;
    };
  }, [mid]);

  useEffect(() => {
    if (shownOrder === null || shownOrder === order) return;
    let alive = true;
    void window
      .fetch(`/api/una-aure?op=singer-songs&mid=${encodeURIComponent(mid)}&order=${order}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { songs?: Song[]; totalSongs?: number } | null) => {
        if (!alive || !d?.songs) return;
        setSongs(d.songs);
        setTotalSongs(d.totalSongs || d.songs.length);
        setShownOrder(order);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [mid, order, shownOrder]);

  const switching = shownOrder !== null && shownOrder !== order;
  const avatarUrl = `/api/una-aure?op=cover&type=singer&id=${encodeURIComponent(mid)}`;
  const setSeenFollow = (on: boolean) => {
    const prev = singerSeen.get(mid);
    if (prev) singerSeen.set(mid, { ...prev, following: on });
  };

  const handleFollowClick = async () => {
    if (!onToggleFollow) return;
    const nextOn = !following;
    const seq = ++followSeqRef.current;
    setFollowing(nextOn);
    setSeenFollow(nextOn);
    const ok = await onToggleFollow({ mid, name: name || initialName || mid }, nextOn);
    if (!ok && followSeqRef.current === seq) {
      setFollowing(!nextOn);
      setSeenFollow(!nextOn);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div style={{ position: "relative", height: "calc(96px + env(safe-area-inset-top))", flex: "none" }}>
        <TopKeys level="second" onBack={onBack} {...(onHome ? { onHome } : {})} />
      </div>
      <div className="ua-scroll" style={{ padding: "0 26px calc(104px + env(safe-area-inset-bottom))" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 96, height: 96, flex: "none", background: UA.coverPh, overflow: "hidden" }}>
            <img src={avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 24, fontWeight: 500, lineHeight: 1.25 }}>{name || "…"}</div>
            {onToggleFollow && (!loading || Boolean(seen)) && !failed && (
              <button type="button" className="ua-water" style={{ marginTop: 10 }} onClick={() => void handleFollowClick()}>
                {following ? "已关注" : "关注"}
              </button>
            )}
          </div>
        </div>

        <div style={{ marginTop: 30, display: "flex", alignItems: "center", gap: 8 }}>
          <PillPick
            label="歌曲还是专辑"
            options={[
              { value: "songs", label: "歌曲" },
              { value: "albums", label: "专辑" },
            ]}
            value={tab}
            onPick={setTab}
            font={PILL_FONT}
            skin={UA_PILL}
          />
          <span style={{ flex: 1 }} />
          {tab === "songs" && (
            <span role="radiogroup" aria-label="排序" style={{ display: "flex", alignItems: "center", marginRight: -6 }}>
              {(["hot", "new"] as const).map((o) => (
                <button
                  key={o}
                  type="button"
                  role="radio"
                  aria-checked={order === o}
                  onClick={() => setOrder(o)}
                  style={{
                    height: 30,
                    border: 0,
                    background: "none",
                    padding: "0 6px",
                    fontSize: 12.5,
                    color: order === o ? UA.ink : UA.tag,
                    cursor: "pointer",
                  }}
                >
                  {o === "hot" ? "热门" : "最新"}
                </button>
              ))}
            </span>
          )}
        </div>

        <div style={{ display: tab === "songs" ? "block" : "none", opacity: switching ? 0.45 : 1, transition: "opacity .2s" }}>
          <div style={{ marginTop: 16, marginBottom: 16, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <PlayAllButton onClick={() => songs.length > 0 && onPlayAll(songs)} />
            <span style={{ fontFamily: "var(--font-latin)", fontSize: 12, color: UA.soft }}>{totalSongs}</span>
          </div>
          {loading && <div style={{ padding: "20px 0", textAlign: "center", color: UA.soft, fontSize: 13 }}>…</div>}
          {!loading && failed && songs.length === 0 && <EmptyNote text="没取到，退出去再进来试试" />}
          {songs.map((s) => {
            const cover = s.album ? `/api/una-aure?op=cover&size=s&id=${encodeURIComponent(s.album)}` : "";
            return (
              <div key={s.mid} style={{ height: 62, display: "flex", alignItems: "center", gap: 13 }}>
                <button
                  type="button"
                  onClick={() => onPick(s)}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    height: "100%",
                    border: 0,
                    background: "none",
                    padding: 0,
                    display: "flex",
                    alignItems: "center",
                    gap: 13,
                    textAlign: "left",
                    color: UA.ink,
                    cursor: "pointer",
                  }}
                >
                  <div style={{ width: 48, height: 48, flex: "none", background: UA.coverPh, overflow: "hidden" }}>
                    <CoverImg src={cover} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 15,
                        lineHeight: 1.35,
                        overflow: "hidden",
                        display: "-webkit-box",
                        WebkitLineClamp: 1,
                        WebkitBoxOrient: "vertical",
                        wordBreak: "break-all",
                      }}
                    >
                      {s.title}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        lineHeight: 1.5,
                        color: UA.soft,
                        overflow: "hidden",
                        display: "-webkit-box",
                        WebkitLineClamp: 1,
                        WebkitBoxOrient: "vertical",
                        wordBreak: "break-all",
                      }}
                    >
                      {s.albumName || s.artist}
                    </div>
                  </div>
                </button>
                <RowKeys song={s} onNextUp={onNextUp} onMore={onMore} />
              </div>
            );
          })}
        </div>

        <div style={{ marginTop: 14, display: tab === "albums" ? "flex" : "none", flexDirection: "column" }}>
          {albums.map((alb) => (
            <button
              key={alb.mid}
              type="button"
              onClick={() => onOpenAlbum(alb)}
              style={{
                width: "100%",
                height: 68,
                border: 0,
                background: "none",
                padding: 0,
                display: "flex",
                alignItems: "center",
                gap: 14,
                textAlign: "left",
                color: UA.ink,
                cursor: "pointer",
              }}
            >
              <div style={{ width: 52, height: 52, flex: "none", background: UA.coverPh, overflow: "hidden" }}>
                <CoverImg src={coverS(alb.mid)} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 15,
                    overflow: "hidden",
                    display: "-webkit-box",
                    WebkitLineClamp: 1,
                    WebkitBoxOrient: "vertical",
                    wordBreak: "break-all",
                  }}
                >
                  {alb.name}
                </div>
                <div style={{ fontSize: 12, color: UA.soft, marginTop: 2 }}>
                  {[alb.publishDate, alb.albumType === "Single" ? "单曲" : alb.albumType].filter(Boolean).join(" · ")}
                </div>
              </div>
              <ChevronRightIcon size={14} color={UA.tag} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export type UnaSearchKind = "song" | "singer" | "album" | "playlist";
export type SearchWithin =
  | "recent"
  | "liked"
  | "his-keep"
  | "daily"
  | "singers"
  | "playlists-own"
  | "playlists-fav"
  | "korea"
  | "ours"
  | "his"
  | "sealed";

type SearchKind = UnaSearchKind;
type SearchMemo = {
  draft: string;
  kind: SearchKind;
  songs: Song[];
  singers: SingerInfo[];
  albums: AlbumInfo[];
  lists: PlaylistSummary[];
};

const EMPTY_SEARCH: SearchMemo = { draft: "", kind: "song", songs: [], singers: [], albums: [], lists: [] };
let searchMemo: SearchMemo = EMPTY_SEARCH;
export function resetUnaSearch(kind: SearchKind = "song"): void {
  searchMemo = { ...EMPTY_SEARCH, kind };
}

export function SearchView({
  only,
  pool,
  onBack,
  onHome,
  onPick,
  onOpenArtist,
  onOpenAlbum,
  onOpenPlaylist,
  onNextUp,
  onMore,
}: {
  only?: SearchKind;
  pool?: SearchPool | null;
  onBack: () => void;
  onHome?: () => void;
  onPick: (s: Song) => void;
  onOpenArtist: (s: SingerInfo) => void;
  onOpenAlbum: (a: AlbumInfo) => void;
  onOpenPlaylist: (p: PlaylistSummary) => void;
  onNextUp?: (s: Song) => void;
  onMore: (s: Song) => void;
}) {
  const [memo] = useState(() => searchMemo);
  const [kind, setKindState] = useState<SearchKind>(only ?? memo.kind);
  const [loading, setLoading] = useState(false);
  const [songs, setSongs] = useState<Song[]>(memo.songs);
  const [singers, setSingers] = useState<SingerInfo[]>(memo.singers);
  const [albums, setAlbums] = useState<AlbumInfo[]>(memo.albums);
  const [lists, setLists] = useState<PlaylistSummary[]>(memo.lists);
  const find = useSearchKey(memo.draft, (q) => void runSearch(q, kind));

  const [failed, setFailed] = useState(false);
  const seqRef = useRef(0);

  async function runSearch(q: string, k: SearchKind) {
    const seq = ++seqRef.current;
    if (!q.trim()) {
      setLoading(false);
      setFailed(false);
      setSongs([]);
      setSingers([]);
      setAlbums([]);
      setLists([]);
      searchMemo = { ...EMPTY_SEARCH, kind: k };
      return;
    }
    if (pool !== undefined) {
      setFailed(false);
      setLoading(pool === null);
      const d = searchWithin(pool ?? {}, q.trim());
      setSongs(d.songs);
      setSingers(d.singers);
      setAlbums(d.albums);
      setLists(d.lists);
      searchMemo = { draft: q, kind: k, ...d };
      return;
    }
    setLoading(true);
    setFailed(false);
    try {
      const r = await window.fetch(`/api/una-aure?op=search&kind=${k}&q=${encodeURIComponent(q.trim())}`);
      if (!r.ok) throw Error("search");
      const d = (await r.json()) as {
        songs?: Song[];
        singers?: SingerInfo[];
        albums?: AlbumInfo[];
        playlists?: PlaylistSummary[];
      };
      if (seq !== seqRef.current) return;
      setSongs(d.songs || []);
      setSingers(d.singers || []);
      setAlbums(d.albums || []);
      setLists(d.playlists || []);
      searchMemo = {
        draft: q,
        kind: k,
        songs: d.songs || [],
        singers: d.singers || [],
        albums: d.albums || [],
        lists: d.playlists || [],
      };
    } catch {
      if (seq === seqRef.current) setFailed(true);
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }

  const queryNow = find.query;
  useEffect(() => {
    if (pool !== undefined && queryNow) void runSearch(queryNow, kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool]);

  function setKind(k: SearchKind) {
    setKindState(k);
    searchMemo = { ...searchMemo, kind: k };
    const q = find.draft.trim();
    if (find.query !== q) find.go();
    if (q) void runSearch(q, k);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div style={{ padding: `${TOP_KEYS_TOP} 16px 10px`, display: "flex", alignItems: "flex-start", gap: 4, flex: "none" }}>
        <LeftKeys level="second" onBack={onBack} {...(onHome ? { onHome } : {})} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              height: 44,
              borderRadius: 22,
              ...UA_GLASS,
              padding: "0 14px 0 16px",
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <input
              type="text"
              value={find.draft}
              onChange={(e) => {
                find.setDraft(e.target.value);
                searchMemo = { ...searchMemo, draft: e.target.value };
              }}
              onKeyDown={searchOnEnter(find.go)}
              enterKeyHint="search"
              aria-label="想一起听的歌"
              autoFocus={!memo.draft}
              style={{
                flex: 1,
                minWidth: 0,
                border: 0,
                outline: "none",
                background: "transparent",
                fontFamily: "var(--font-song)",
                fontSize: 16,
                color: UA.ink,
                caretColor: UA.ink,
              }}
            />
            <SearchKey filled={find.filled} onFind={find.go} onClear={find.clear} size={17} color={UA.soft} />
          </div>
          {!only && (
            <div style={{ marginTop: 12, display: "flex" }}>
              <PillPick
                label="搜什么"
                options={[
                  { value: "song", label: "歌曲" },
                  { value: "singer", label: "歌手" },
                  { value: "album", label: "专辑" },
                  { value: "playlist", label: "歌单" },
                ]}
                value={kind}
                onPick={setKind}
                font={PILL_FONT}
                skin={UA_PILL}
              />
            </div>
          )}
        </div>
        <NightKey />
      </div>
      <div className="ua-scroll" style={{ padding: "6px 26px calc(104px + env(safe-area-inset-bottom))" }}>
        {loading && <div style={{ padding: "24px 0", textAlign: "center", fontSize: 13, color: UA.soft }}>…</div>}
        {!loading && failed && <EmptyNote text="没搜到，再试一次" />}

        {kind === "song" &&
          songs.map((s) => (
            <div key={s.mid} style={{ height: 62, display: "flex", alignItems: "center", gap: 13 }}>
              <button
                type="button"
                onClick={() => onPick(s)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: "100%",
                  border: 0,
                  background: "none",
                  padding: 0,
                  display: "flex",
                  alignItems: "center",
                  gap: 13,
                  textAlign: "left",
                  color: UA.ink,
                  cursor: "pointer",
                }}
              >
                <div style={{ width: 48, height: 48, flex: "none", background: UA.coverPh, overflow: "hidden" }}>
                  <CoverImg src={coverS(s.album)} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 15,
                      lineHeight: 1.35,
                      overflow: "hidden",
                      display: "-webkit-box",
                      WebkitLineClamp: 1,
                      WebkitBoxOrient: "vertical",
                      wordBreak: "break-all",
                    }}
                  >
                    {s.title}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      lineHeight: 1.5,
                      color: UA.soft,
                      overflow: "hidden",
                      display: "-webkit-box",
                      WebkitLineClamp: 1,
                      WebkitBoxOrient: "vertical",
                      wordBreak: "break-all",
                    }}
                  >
                    {s.artist}
                  </div>
                </div>
              </button>
              <RowKeys song={s} onNextUp={onNextUp} onMore={onMore} />
            </div>
          ))}

        {kind === "singer" &&
          singers.map((sg) => (
            <button
              key={sg.mid}
              type="button"
              onClick={() => onOpenArtist(sg)}
              style={{
                width: "100%",
                height: 62,
                border: 0,
                background: "none",
                padding: 0,
                display: "flex",
                alignItems: "center",
                gap: 13,
                textAlign: "left",
                color: UA.ink,
                cursor: "pointer",
              }}
            >
              <div style={{ width: 48, height: 48, flex: "none", background: UA.coverPh, overflow: "hidden" }}>
                <CoverImg src={singerS(sg.mid)} />
              </div>
              <div style={{ flex: 1, minWidth: 0, fontSize: 15 }}><Mid>{sg.name}</Mid></div>
              <SingerChevron />
            </button>
          ))}

        {kind === "album" && albums.map((al) => <AlbumRow key={al.mid} album={al} onOpen={onOpenAlbum} />)}

        {kind === "playlist" &&
          lists.map((pl) => (
            <button
              key={pl.id}
              type="button"
              onClick={() => onOpenPlaylist(pl)}
              style={{
                width: "100%",
                height: 62,
                border: 0,
                background: "none",
                padding: 0,
                display: "flex",
                alignItems: "center",
                gap: 13,
                textAlign: "left",
                color: UA.ink,
                cursor: "pointer",
              }}
            >
              <div style={{ width: 48, height: 48, flex: "none", background: UA.coverPh, overflow: "hidden" }}>
                {pl.cover && <CoverImg src={pl.cover} referrer />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 15,
                    overflow: "hidden",
                    display: "-webkit-box",
                    WebkitLineClamp: 1,
                    WebkitBoxOrient: "vertical",
                    wordBreak: "break-all",
                  }}
                >
                  {pl.title}
                </div>
                {pl.count > 0 && <div style={{ fontSize: 12, color: UA.soft }}>{pl.count} 首</div>}
              </div>
              <ChevronRightIcon size={14} color={UA.tag} />
            </button>
          ))}
      </div>
    </div>
  );
}

export function StatsView({
  onBack,
  onHome,
  onPick,
  onPlayAll,
  onNextUp,
  onMore,
  onOpenArtist,
  onOpenAlbum,
}: {
  onBack: () => void;
  onHome?: () => void;
  onPick: (song: Song) => void;
  onPlayAll: (songs: Song[]) => void;
  onNextUp: (song: Song) => void;
  onMore: (song: Song) => void;
  onOpenArtist: (singer: { mid: string; name: string }) => void;
  onOpenAlbum: (album: { mid: string; name: string; artist?: string }) => void;
}) {
  const [range, setRange] = useState<StatsRange>("month");
  const [group, setGroup] = useState<StatsGroup>("artist");
  const [data, setData] = useState<StatsData>({ hours: 0, songs: 0, items: [] });
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    window
      .fetch(`/api/una-aure?op=stats&range=${range}&group=${group}`)
      .then((r) => r.json())
      .then((d: StatsData) => {
        if (!alive) return;
        setData(d);
        setLoaded(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [range, group]);

  const rankedSongs = group === "song" ? data.items.flatMap((item) => (item.song ? [item.song] : [])) : [];
  const top3 = data.items.slice(0, 3);
  const rest = data.items.slice(3);

  const openOf = (item: StatsItem): (() => void) | null => {
    if (item.song) {
      const song = item.song;
      return () => onPick(song);
    }
    if (item.album) {
      const album = item.album;
      return () => onOpenAlbum(album);
    }
    if (item.singerMid) {
      const mid = item.singerMid;
      return () => onOpenArtist({ mid, name: item.name });
    }
    return null;
  };

  const coverOf = (item: StatsData["items"][number]) =>
    item.cover
      ? `/api/una-aure?op=cover${item.coverType === "singer" ? "&type=singer" : ""}&id=${encodeURIComponent(item.cover)}`
      : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <SubTopBar title="Listening" onBack={onBack} {...(onHome ? { onHome } : {})} />
      <div className="ua-scroll" style={{ padding: "0 26px calc(104px + env(safe-area-inset-bottom))" }}>
        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", marginTop: 0 }}>
          <span style={{ fontFamily: '"Playfair Display", var(--font-latin), serif', fontSize: 44, lineHeight: 1, color: UA.ink }}>
            {data.hours}
          </span>
          <span style={{ fontFamily: "var(--font-latin)", fontSize: 14, color: UA.soft, marginLeft: 5, ...STATS_WORD_DOWN }}>hours</span>
          <span style={{ margin: "0 16px", color: UA.tag, transform: "translateY(2.25px)" }}>·</span>
          <span style={{ fontFamily: '"Playfair Display", var(--font-latin), serif', fontSize: 44, lineHeight: 1, color: UA.ink }}>
            {data.songs}
          </span>
          <span style={{ fontFamily: "var(--font-latin)", fontSize: 14, color: UA.soft, marginLeft: 5, ...STATS_WORD_DOWN }}>songs</span>
        </div>

        <div style={{ marginTop: 30, display: "flex", justifyContent: "space-between", gap: 8 }}>
          <PillPick
            label="多长时间"
            options={[
              { value: "week", label: "周" },
              { value: "month", label: "月" },
              { value: "year", label: "年" },
            ]}
            value={range}
            onPick={setRange}
            font={PILL_FONT}
            skin={UA_PILL}
          />
          <PillPick
            label="按什么排"
            options={[
              { value: "artist", label: "歌手" },
              { value: "song", label: "歌曲" },
              { value: "album", label: "专辑" },
            ]}
            value={group}
            onPick={setGroup}
            font={PILL_FONT}
            skin={UA_PILL}
          />
        </div>

        {group === "song" && rankedSongs.length > 0 && (
          <div style={{ marginTop: 16, display: "flex" }}>
            <PlayAllButton onClick={() => onPlayAll(rankedSongs)} />
          </div>
        )}

        {loaded && data.items.length === 0 && <EmptyNote text="这段时间还没听歌" />}

        {top3.length > 0 && (
          <div style={{ marginTop: 48, display: "flex", alignItems: "flex-start", justifyContent: "center", gap: 11, height: 220 }}>
            {[top3[1], top3[0], top3[2]].map((item, slot) => {
              if (!item) return <div key={slot} style={{ width: 92 }} />;
              const rank = slot === 1 ? 1 : slot === 0 ? 2 : 3;
              const size = rank === 1 ? 116 : 92;
              const rot = rank === 1 ? 2 : rank === 2 ? -5 : 6;
              const imgUrl = coverOf(item);
              const open = openOf(item);
              return (
                <div
                  key={item.key}
                  {...(open ? { role: "button", tabIndex: 0, onClick: open } : {})}
                  style={{
                    width: size,
                    textAlign: "center",
                    marginTop: rank === 1 ? 0 : rank === 2 ? 34 : 44,
                    cursor: open ? "pointer" : undefined,
                  }}
                >
                  <div
                    style={{
                      position: "relative",
                      width: size,
                      height: size,
                      padding: 5,
                      boxSizing: "border-box",
                      background: "#fff",
                      boxShadow: "0 8px 20px -8px rgba(0,0,0,.28)",
                      transform: `rotate(${rot}deg)`,
                    }}
                  >
                    <div style={{ width: "100%", height: "100%", background: UA.coverPh, overflow: "hidden" }}>
                      {imgUrl && (
                        <img src={imgUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                      )}
                    </div>
                    <div
                      style={{
                        position: "absolute",
                        left: -8,
                        top: -22,
                        fontFamily: '"Alex Brush", cursive',
                        fontSize: rank === 1 ? 34 : 28,
                        lineHeight: 1,
                        color: UA.ink,
                      }}
                    >
                      {rank}
                    </div>
                  </div>
                  <div
                    style={{
                      marginTop: 12,
                      fontSize: rank === 1 ? 15 : 13.5,
                      lineHeight: 1.3,
                      overflow: "hidden",
                      display: "-webkit-box",
                      WebkitLineClamp: 1,
                      WebkitBoxOrient: "vertical",
                      wordBreak: "break-all",
                    }}
                  >
                    {item.name}
                  </div>
                  <div style={{ fontFamily: '"Playfair Display", var(--font-latin), serif', fontSize: 12, color: UA.soft }}>
                    {item.count}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div style={{ marginTop: -2, display: "flex", flexDirection: "column" }}>
          {rest.map((item, idx) => {
            const imgUrl = coverOf(item);
            const open = openOf(item);
            return (
              <div key={item.key} style={{ height: 52, display: "flex", alignItems: "center", gap: 13 }}>
                <button
                  type="button"
                  disabled={!open}
                  onClick={open ?? undefined}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    height: "100%",
                    border: 0,
                    background: "none",
                    padding: 0,
                    display: "flex",
                    alignItems: "center",
                    gap: 13,
                    textAlign: "left",
                    color: UA.ink,
                    cursor: open ? "pointer" : "default",
                    font: "inherit",
                  }}
                >
                  <div style={{ width: 16, flex: "none", fontFamily: '"Playfair Display", var(--font-latin), serif', fontSize: 14, color: UA.soft, transform: "translateY(-1.05px)" }}>
                    {idx + 4}
                  </div>
                  <div style={{ width: 40, height: 40, flex: "none", background: UA.coverPh, overflow: "hidden" }}>
                    {imgUrl && (
                      <img src={imgUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                    )}
                  </div>
                  <div
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: 15,
                      overflow: "hidden",
                      display: "-webkit-box",
                      WebkitLineClamp: 1,
                      WebkitBoxOrient: "vertical",
                      wordBreak: "break-all",
                    }}
                  >
                    {item.name}
                  </div>
                </button>
                {item.song && <RowKeys song={item.song} onNextUp={onNextUp} onMore={onMore} />}
                <span style={{ fontFamily: '"Playfair Display", var(--font-latin), serif', fontSize: 12.5, color: UA.soft, transform: "translateY(-1.65px)" }}>
                  {item.count}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export type DisplayNames = {
  userName: string;
  aiName: string;
};

export type Song = {
  mid: string;
  id: number;
  title: string;
  artist: string;
  album: string;
  albumName?: string;
  singerMid?: string;
  seconds: number;
  /** Chorus start in seconds (`file.try_begin` from QQ Music). */
  chorus?: number;
};

export type Line = {
  at: number;
  text: string;
  trans?: string;
};

export type PlayMode = "order" | "shuffle" | "single";

export type Entry = {
  key: string;
  song: Song;
  /** Internal role marker: "她" = user, "他" = AI companion. Displayed via `DisplayNames`. */
  by: "他" | "她";
  lyrics: Line[];
  at?: number;
  /** `false` when queued without blocking on detail/lyrics fetch; filled lazily around current index. */
  ready?: boolean;
};

export type Player = {
  queue: Entry[];
  index: number;
  pos: number;
  play: boolean;
  mode: PlayMode;
  loop: boolean;
  /** Increments ONLY when playback position genuinely jumps (`player-logic.ts`). */
  serial: number;
  /** History stack of played entry keys for shuffle-prev navigation. */
  back?: string[];
};

export type NoteLine = {
  i: number;
  at: number;
  text: string;
};

export type NoteEntry = {
  id: number;
  mid: string;
  stamp: number;
  lines?: NoteLine[];
  pos: number;
  author: "她" | "他";
  body: string;
  createdAt: number;
};

export type EarSegment = {
  start: number;
  end: number;
  text: string;
};

export type EarStatus = "pending" | "running" | "done" | "failed";

export type EarRecord = {
  mid: string;
  title: string;
  artist: string;
  status: EarStatus;
  signal: string;
  segments: EarSegment[];
  summary: string;
  model: string;
  error: string;
  updatedAt: number;
};

export type OursTag = string;

export type OursItem = {
  song: Song;
  tags: OursTag[];
  at: number;
};

export type RecentItem = {
  song: Song;
  by: "她" | "他";
  at: number;
  listened: number;
};

export type ChartItem = {
  rank: number;
  rankType: 1 | 2 | 3 | 4;
  rankValue: string;
  song: Song;
};

export type SingerInfo = {
  mid: string;
  name: string;
};

export type AlbumInfo = {
  mid: string;
  name: string;
  artist: string;
  publishDate: string;
  albumType?: string;
};

export type PlaylistSummary = {
  id: string;
  title: string;
  dir: number;
  count: number;
  cover: string;
  kind?: "own" | "fav";
};

export type ShareTicket = {
  id: number;
  messageId: number | null;
  song: Song;
  pos: number;
  lyrics: { text: string; trans?: string }[];
  sender: "her" | "him";
  signer: string;
  createdAt: number;
  deliverAt?: number;
  status?: Exclude<ShareStatus, "sent">;
  note?: string;
};

export type ShareStatus = "pending" | "sending" | "sent" | "failed";

export type StatsRange = "week" | "month" | "year";
export type StatsGroup = "artist" | "song" | "album";

export type StatsItem = {
  key: string;
  name: string;
  sub?: string;
  cover: string;
  coverType: "album" | "singer";
  count: number;
  seconds: number;
  singerMid?: string;
  album?: { mid: string; name: string; artist: string };
  song?: Song;
};

export type StatsData = {
  hours: number;
  songs: number;
  items: StatsItem[];
};

export type LiveState = {
  v: string;
  names: DisplayNames;
  player: Player;
  notes: NoteEntry[];
  shares: number;
  ear: { status: EarStatus; segments: EarSegment[]; summary: string } | null;
  hisListening: { mid: string; title: string; artist: string } | null;
  together: boolean;
  expires: number;
};

export type SongMarks = { notes: NoteEntry[]; shares: number };

export type HomeState = {
  ours: OursItem[];
  recent: RecentItem[];
  hisListened: Song[];
  hisKeep: Song[];
  statsHours: number;
  sealed: number;
};

export type PageState = LiveState & HomeState;

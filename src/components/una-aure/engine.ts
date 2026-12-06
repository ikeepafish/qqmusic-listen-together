import { useSyncExternalStore } from "react";
import { getJson, postJson, postJsonKeepalive } from "../../lib/client/api.ts";
import { tick } from "../../lib/client/haptic.ts";
import { applyOp, emptyPlayer, shuffleNext, type PlayerOp } from "../../lib/una-aure/player-logic.ts";
import type { Entry, HomeState, LiveState, Player, PlayMode, Song, SongMarks } from "../../lib/una-aure/types.ts";
import { getPos, setAudioDur, setPos } from "./pos-store.ts";

export type EngineState = {
  player: Player;
  live: LiveState | null;
  loaded: boolean;
  home: HomeState | null;
  toast: { text: string; at: number } | null;
  flash: { key: string; at: number } | null;
  marks: Record<string, SongMarks>;
  pendingPick: Song | null;
};

const fresh = (): EngineState => ({
  player: emptyPlayer(),
  live: null,
  loaded: false,
  home: null,
  toast: null,
  flash: null,
  marks: {},
  pendingPick: null,
});

let S: EngineState = fresh();
const subs = new Set<() => void>();
let unauthorizedHandler: (() => void) | null = null;

export function setOnUnauthorized(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

function set(patch: Partial<EngineState>): void {
  S = { ...S, ...patch };
  for (const fn of subs) fn();
  if ("player" in patch) {
    fetchMissingMarks();
  }
}

export function clearPendingPick(): void {
  if (S.pendingPick !== null) {
    set({ pendingPick: null });
  }
}

const marksAsked = new Set<string>();
let marksTick = 0;
const marksLiveAt = new Map<string, number>();

function fetchMissingMarks(): void {
  const { queue, index } = S.player;
  if (queue.length === 0 || typeof window === "undefined") return;
  const order = [queue[index], queue[(index + 1) % queue.length], ...queue];
  const want: string[] = [];
  for (const e of order) {
    const mid = e?.song.mid;
    if (!mid || mid in S.marks || marksAsked.has(mid) || want.includes(mid)) continue;
    want.push(mid);
    if (want.length >= 100) break;
  }
  if (want.length > 0) void loadMarks(want);
}

async function loadMarks(mids: string[]): Promise<void> {
  const startTick = marksTick;
  for (const mid of mids) marksAsked.add(mid);
  const r = await getJson<Record<string, SongMarks>>(
    `/api/una-aure?op=marks&mids=${mids.map(encodeURIComponent).join(",")}`,
  );
  for (const mid of mids) marksAsked.delete(mid);
  if (r.status === 401) {
    unauthorizedHandler?.();
    return;
  }
  if (!r.ok || !r.data) return;
  const got = Object.entries(r.data).filter(([mid]) => (marksLiveAt.get(mid) ?? -1) <= startTick);
  if (got.length > 0) set({ marks: { ...S.marks, ...Object.fromEntries(got) } });
}

export async function refreshMarks(mid: string): Promise<void> {
  if (mid) await loadMarks([mid]);
}

const subscribe = (fn: () => void) => {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
};

const SERVER_SNAPSHOT: EngineState = S;
export function useEngine(): EngineState {
  return useSyncExternalStore(subscribe, () => S, () => SERVER_SNAPSHOT);
}
export const engineState = (): EngineState => S;

export function toast(text: string): void {
  set({ toast: { text, at: Date.now() } });
}

/* ───────── Playback diagnostic trace (`lib/una-aure/trace.ts`) ───────── */

let traceUntil = 0;
let traceBuf: { at: number; kind: string; vis: string; detail: string }[] = [];
let traceTimer: ReturnType<typeof setTimeout> | null = null;

function traceOpen(ms = 30_000): void {
  traceUntil = Math.max(traceUntil, Date.now() + ms);
}

function flushTrace(): void {
  if (traceTimer !== null) clearTimeout(traceTimer);
  traceTimer = null;
  if (traceBuf.length === 0) return;
  const events = traceBuf;
  traceBuf = [];
  postJsonKeepalive("/api/debug/una-play", { events });
}

function trace(kind: string, detail = ""): void {
  if (Date.now() > traceUntil) return;
  const vis = typeof document === "undefined" ? "" : document.visibilityState;
  traceBuf.push({ at: Date.now(), kind, vis, detail });
  if (traceBuf.length >= 40) flushTrace();
  else if (traceTimer === null) traceTimer = setTimeout(flushTrace, 4000);
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushTrace();
  });
  window.addEventListener("pagehide", flushTrace);
}

const titleOf = (e: Entry | undefined) => (e ? e.song.title : "-");

/* ───────── <audio> management ───────── */

let audio: HTMLAudioElement | null = null;
let lastKey = "";
let lastSerial = -1;
let quietUntil = 0;
let borrowed = 0;
let seekOnLoad: number | null = null;
let errorsInRow = 0;

export const audioUrl = (mid: string) => `/api/una-aure?op=audio&mid=${encodeURIComponent(mid)}`;

export function attachAudio(el: HTMLAudioElement | null): void {
  audio = el;
  lastKey = "";
  lastSerial = -1;
  if (el) syncAudio(S.player);
}

export function audioPlaying(): boolean {
  return Boolean(audio && !audio.paused && !audio.ended);
}

function hush(): void {
  quietUntil = Date.now() + 900;
}

export function syncAudio(p: Player): void {
  const el = audio;
  if (!el) return;
  const cur = p.queue[p.index];
  if (!cur) {
    if (lastKey) {
      hush();
      el.pause();
      el.removeAttribute("src");
      el.load();
      lastKey = "";
      setPos(0);
    }
    return;
  }
  if (cur.key !== lastKey) {
    lastKey = cur.key;
    lastSerial = p.serial;
    hush();
    trace("src", `${titleOf(cur)} at ${Math.round(p.pos || 0)}s play=${p.play}`);
    el.src = audioUrl(cur.song.mid);
    setAudioDur(0);
    seekOnLoad = p.pos > 0.5 ? p.pos : null;
    setPos(p.pos || 0);
  } else if (p.serial !== lastSerial) {
    lastSerial = p.serial;
    if (Math.abs(el.currentTime - p.pos) > 1) {
      try {
        el.currentTime = p.pos;
      } catch {
        seekOnLoad = p.pos;
      }
      setPos(p.pos);
    }
  }
  if (p.play && borrowed === 0) {
    if (el.paused) {
      trace("play_call", titleOf(cur));
      el.play().then(
        () => trace("play_ok", titleOf(cur)),
        (err: unknown) => {
          const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : "?";
          trace("play_fail", `${name}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 150));
          if (err instanceof DOMException && err.name === "NotAllowedError") localPause("not_allowed");
        },
      );
    }
  } else if (!el.paused) {
    hush();
    el.pause();
  }
}

function audioPos(): number {
  if (seekOnLoad !== null) return seekOnLoad;
  return audio?.currentTime ?? getPos();
}

function localPause(why: string): void {
  const cur = S.player.queue[S.player.index];
  trace("local_pause", `${why} ${titleOf(cur)} at ${Math.round(audioPos())}s`);
  if (!cur || !S.player.play) return;
  const pos = audioPos();
  dispatch({ t: "pause", key: cur.key, pos }, { action: "pause", key: cur.key, pos });
}

export const audioEvents = {
  loadedMetadata() {
    if (audio) setAudioDur(audio.duration);
    if (audio && seekOnLoad !== null) {
      try {
        audio.currentTime = seekOnLoad;
      } catch {
        // Ignore if duration is not seekable yet
      }
      seekOnLoad = null;
    }
  },
  timeUpdate() {
    if (audio) setPos(audio.currentTime);
  },
  playing() {
    errorsInRow = 0;
    trace("playing", titleOf(current()));
  },
  ended() {
    const cur = S.player.queue[S.player.index];
    if (!cur) return;
    traceOpen();
    trace("ended", `${titleOf(cur)} ${S.player.index + 1}/${S.player.queue.length} ${S.player.mode}`);
    step("ended");
    trace("step", `-> ${titleOf(current())} play=${S.player.play}`);
  },
  pause() {
    const el = audio;
    if (!el) return;
    const quiet = Date.now() < quietUntil;
    trace("pause_event", quiet ? "internal" : el.ended ? "ended" : borrowed > 0 ? "borrowed" : "system_pause");
    if (quiet || el.ended || borrowed > 0) return;
    if (S.player.play) localPause("system_pause");
  },
  error() {
    const el = audio;
    const cur = S.player.queue[S.player.index];
    if (!el || !cur || !el.error || !el.getAttribute("src")) return;
    errorsInRow += 1;
    trace("error", `${titleOf(cur)} code=${el.error.code}`);
    if (errorsInRow > 3 || S.player.queue.length <= 1) {
      toast("这首放不了");
      localPause("error");
      return;
    }
    toast("这首放不了，换下一首");
    step("next");
  },
};

/* ───────── Server sync ───────── */

let opSeq = 0;
let inflight = 0;

function withLyrics(next: Player, prev: Player): Player {
  const byKey = new Map(prev.queue.map((e) => [e.key, e]));
  let changed = false;
  const queue = next.queue.map((e) => {
    if (e.lyrics.length > 0) return e;
    const old = byKey.get(e.key);
    if (old && old.lyrics.length > 0) {
      changed = true;
      return { ...e, lyrics: old.lyrics };
    }
    return e;
  });
  return changed ? { ...next, queue } : next;
}

function accept(next: LiveState): void {
  const player = withLyrics(next.player, S.player);
  if (!S.loaded && player.play && player.queue[player.index]) {
    traceOpen();
    trace(
      "boot",
      `${titleOf(player.queue[player.index])} at ${Math.round(player.pos)}s play=true audio=${Boolean(audio)}`,
    );
  }
  const mid = next.player.queue[next.player.index]?.song.mid;
  if (mid) marksLiveAt.set(mid, ++marksTick);
  const marks = mid ? { ...S.marks, [mid]: { notes: next.notes, shares: next.shares } } : S.marks;
  set({ live: next, player, loaded: true, marks });
  syncAudio(player);
}

let liveV = "";
let polling = false;

export async function refreshLive(): Promise<void> {
  if (polling) return;
  polling = true;
  const seqAtStart = opSeq;
  try {
    const r = await getJson<LiveState | { same: true; v: string }>(
      `/api/una-aure?op=live&v=${encodeURIComponent(liveV)}`,
    );
    if (r.status === 401) {
      unauthorizedHandler?.();
      return;
    }
    if (!r.ok || !r.data) return;
    if ("same" in r.data) {
      if (!S.loaded) set({ loaded: true });
      return;
    }
    if (inflight > 0 || seqAtStart !== opSeq) return;
    liveV = r.data.v;
    accept(r.data);
  } finally {
    polling = false;
  }
}

let homeSeq = 0;
export async function refreshHome(): Promise<void> {
  const seq = ++homeSeq;
  const r = await getJson<HomeState>("/api/una-aure?op=home");
  if (r.status === 401) {
    unauthorizedHandler?.();
    return;
  }
  if (r.ok && r.data && seq === homeSeq) set({ home: r.data });
}

export function patchHome(fn: (h: HomeState) => HomeState): void {
  if (S.home) set({ home: fn(S.home) });
}

type Reply = { ok: true; dup?: boolean; live?: LiveState };

function dispatch(
  op: PlayerOp,
  wire: Record<string, unknown>,
  failText = "没成，再点一次",
  onOk?: () => void,
): { dup: boolean; noop: boolean } {
  let dup = false;
  let noop = false;
  try {
    const r = applyOp(S.player, op);
    dup = r.dup;
    noop = r.noop;
    if (!r.noop) {
      set({ player: r.player });
      syncAudio(r.player);
    }
  } catch (err) {
    toast(err instanceof Error ? err.message : failText);
    return { dup: false, noop: true };
  }
  const seq = ++opSeq;
  inflight += 1;
  void postJson<Reply>("/api/una-aure", wire, { timeoutMs: 30_000 }).then((res) => {
    inflight -= 1;
    if (res.status === 401) {
      unauthorizedHandler?.();
      return;
    }
    if (res.ok) {
      onOk?.();
      const next = res.data?.live;
      if (next && seq === opSeq && inflight === 0) {
        liveV = next.v;
        accept(next);
      }
      return;
    }
    toast(res.error?.message && !/^[a-z_]+$/.test(res.error.message) ? res.error.message : failText);
    opSeq += 1;
    liveV = "";
    void refreshLive();
  });
  return { dup, noop };
}

const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

const wireSong = (s: Song) => ({
  mid: s.mid,
  id: s.id,
  title: s.title,
  artist: s.artist,
  album: s.album,
  ...(s.albumName ? { albumName: s.albumName } : {}),
  ...(s.singerMid ? { singerMid: s.singerMid } : {}),
  seconds: s.seconds,
  ...(s.chorus ? { chorus: s.chorus } : {}),
});

const entryOf = (s: Song, key = newKey()): Entry => ({ key, song: s, lyrics: [], by: "她", ready: false });

function current(): Entry | undefined {
  return S.player.queue[S.player.index];
}

function step(dir: "prev" | "next" | "ended"): void {
  const cur = current();
  if (!cur) return;
  const p = S.player;
  const backs = (p.back ?? []).filter((k) => k !== cur.key && p.queue.some((e) => e.key === k));
  const to =
    p.mode === "shuffle" && p.queue.length > 1 && !(dir === "prev" && backs.length > 0)
      ? shuffleNext(p.index, p.queue.length)
      : undefined;
  dispatch(
    { t: "step", dir, key: cur.key, ...(to !== undefined ? { to } : {}) },
    { action: dir, key: cur.key, ...(to !== undefined ? { to } : {}) },
  );
}

export const una = {
  pick(s: Song) {
    const key = newKey();
    dispatch({ t: "pick", entry: entryOf(s, key) }, { action: "pick", mid: s.mid, key, song: wireSong(s) }, "没放成，再点一次");
  },
  queue(s: Song) {
    const key = newKey();
    const r = dispatch(
      { t: "queue", entry: entryOf(s, key) },
      { action: "queue", mid: s.mid, key, song: wireSong(s) },
      "没加上，再点一次",
    );
    if (r.dup) {
      const hit = S.player.queue.find((e) => e.song.mid === s.mid);
      if (hit) set({ flash: { key: hit.key, at: Date.now() } });
      tick();
    }
  },
  nextUp(s: Song) {
    const key = newKey();
    dispatch(
      { t: "next-up", entry: entryOf(s, key) },
      { action: "next-up", mid: s.mid, key, song: wireSong(s) },
      "没加上，再点一次",
      () => {
        toast("已排到下一首");
        tick();
      },
    );
  },
  playAll(list: Song[]) {
    if (list.length === 0) return;
    const entries = list.slice(0, 500).map((s) => entryOf(s));
    dispatch(
      { t: "replace", entries },
      { action: "queue-many", songs: entries.map((e) => wireSong(e.song)), keys: entries.map((e) => e.key) },
      "没放成，再点一次",
    );
  },
  remove(key: string) {
    dispatch({ t: "remove", key }, { action: "remove", key });
  },
  clear() {
    dispatch({ t: "clear", all: true }, { action: "clear", all: true });
  },
  reorder(from: number, to: number) {
    dispatch({ t: "reorder", from, to }, { action: "reorder", from, to });
  },
  jump(key: string) {
    dispatch({ t: "jump", key }, { action: "jump", key });
  },
  play() {
    const cur = current();
    if (!cur) return;
    const pos = audioPos();
    dispatch({ t: "play", key: cur.key, pos }, { action: "play", key: cur.key, pos });
  },
  pause() {
    const cur = current();
    if (!cur) return;
    const pos = audioPos();
    dispatch({ t: "pause", key: cur.key, pos }, { action: "pause", key: cur.key, pos });
  },
  toggle() {
    if (S.player.play) una.pause();
    else una.play();
  },
  prev() {
    const cur = current();
    if (cur && (audio?.currentTime ?? 0) > 3 && S.player.mode !== "shuffle") {
      una.seek(0);
      return;
    }
    step("prev");
  },
  next() {
    step("next");
  },
  seek(sec: number) {
    const cur = current();
    if (!cur) return;
    setPos(sec);
    dispatch({ t: "seek", key: cur.key, pos: sec }, { action: "seek", key: cur.key, pos: sec });
  },
  mode(m: PlayMode) {
    dispatch({ t: "mode", mode: m }, { action: "mode", mode: m });
  },
};

export function openUnaSong(s: Song): void {
  const cur = current();
  if (!cur || cur.song.mid !== s.mid) una.pick(s);
  set({ pendingPick: s });
}

export function reportProgress(): void {
  const cur = current();
  const el = audio;
  if (!cur || !el || el.paused || !S.player.play) return;
  postJsonKeepalive("/api/una-aure", { action: "progress", key: cur.key, pos: el.currentTime });
}

export function borrowUnaAudio(): () => void {
  const cur = current();
  const wasPlaying = Boolean(cur && S.player.play);
  borrowed += 1;
  if (wasPlaying && audio && !audio.paused) {
    hush();
    audio.pause();
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    borrowed = Math.max(0, borrowed - 1);
    if (borrowed > 0) return;
    if (wasPlaying && cur && current()?.key === cur.key && S.player.play) syncAudio(S.player);
  };
}

export function _resetEngineForTest(): void {
  if (audio) {
    hush();
    audio.pause();
    audio.removeAttribute("src");
  }
  S = fresh();
  marksAsked.clear();
  marksLiveAt.clear();
  marksTick = 0;
  opSeq = 0;
  inflight = 0;
  liveV = "";
  polling = false;
  audio = null;
  lastKey = "";
  lastSerial = -1;
  borrowed = 0;
}

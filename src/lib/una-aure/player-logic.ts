/**
 * Pure state machine shared identically by server (`store.ts`) and browser (`engine.ts`).
 *
 * `serial` increments ONLY when the playback position genuinely jumps (switching tracks,
 * seeking, restarting single-loop, or restarting from end). Mode changes, queue drag-reordering,
 * removing other tracks, or clearing non-current tracks keep `serial` untouched so `<audio>`
 * never stutters or rewinds.
 */
import type { Entry, Player, PlayMode } from "./types.ts";

export const QUEUE_MAX = 500;
const BACK_MAX = 50;

export type PlayerOp =
  | { t: "pick"; entry: Entry }
  | { t: "queue"; entry: Entry }
  | { t: "next-up"; entry: Entry }
  | { t: "replace"; entries: Entry[] }
  | { t: "remove"; key: string }
  | { t: "clear"; all?: boolean }
  | { t: "reorder"; from: number; to: number }
  | { t: "jump"; key: string }
  | { t: "play"; key?: string; pos?: number }
  | { t: "pause"; key?: string; pos?: number }
  | { t: "seek"; key?: string; pos: number }
  | { t: "progress"; key?: string; pos: number }
  | { t: "step"; dir: "prev" | "next" | "ended"; key?: string; to?: number }
  | { t: "mode"; mode: PlayMode };

export type OpResult = {
  player: Player;
  started: Entry | null;
  dup: boolean;
  noop: boolean;
};

export const emptyPlayer = (): Player => ({
  queue: [],
  index: 0,
  pos: 0,
  play: false,
  mode: "order",
  loop: false,
  serial: 0,
  back: [],
});

function copy(p: Player): Player {
  return { ...p, queue: [...p.queue], back: [...(p.back ?? [])] };
}

function current(p: Player): Entry | undefined {
  return p.queue[p.index];
}

function startAt(p: Player, index: number): Entry {
  const before = current(p);
  if (before && index !== p.index) p.back = [...(p.back ?? []), before.key].slice(-BACK_MAX);
  p.index = index;
  p.pos = 0;
  p.play = true;
  p.serial++;
  return p.queue[index]!;
}

function merged(existing: Entry, fresh: Entry): Entry {
  if (fresh.ready === false) return { ...existing, by: fresh.by };
  const rest = { ...existing };
  delete rest.ready;
  return {
    ...rest,
    song: fresh.song,
    lyrics: fresh.lyrics.length ? fresh.lyrics : existing.lyrics,
    by: fresh.by,
  };
}

function placeAfterCurrent(p: Player, entry: Entry): number {
  const curKey = current(p)?.key;
  const at = p.queue.findIndex((item) => item.song.mid === entry.song.mid);
  let item = entry;
  if (at >= 0) {
    item = merged(p.queue[at]!, entry);
    p.queue.splice(at, 1);
  } else if (p.queue.length >= QUEUE_MAX) {
    throw Error("队列已满");
  }
  const cur = curKey ? p.queue.findIndex((x) => x.key === curKey) : -1;
  p.index = cur >= 0 ? cur : 0;
  const target = cur >= 0 ? cur + 1 : 0;
  p.queue.splice(target, 0, item);
  return target;
}

export function applyOp(input: Player, op: PlayerOp, rand: () => number = Math.random): OpResult {
  const p = copy(input);
  const out = (started: Entry | null = null, extra: Partial<OpResult> = {}): OpResult => ({
    player: p,
    started,
    dup: false,
    noop: false,
    ...extra,
  });
  const noop = (): OpResult => ({ player: input, started: null, dup: false, noop: true });
  const cur = current(p);
  const keyOk = (key?: string) => Boolean(cur) && (!key || key === cur!.key);

  switch (op.t) {
    case "pick": {
      if (p.queue.length === 0) {
        p.queue.push(op.entry);
        p.index = 0;
        return out(startAt(p, 0));
      }
      if (cur && cur.song.mid === op.entry.song.mid) {
        p.queue[p.index] = merged(cur, op.entry);
        p.play = true;
        return out(null);
      }
      const target = placeAfterCurrent(p, op.entry);
      return out(startAt(p, target));
    }
    case "queue": {
      const at = p.queue.findIndex((item) => item.song.mid === op.entry.song.mid);
      if (at >= 0) {
        p.queue[at] = merged(p.queue[at]!, op.entry);
        return out(null, { dup: true });
      }
      if (p.queue.length >= QUEUE_MAX) throw Error("队列已满");
      p.queue.push(op.entry);
      if (p.queue.length === 1) {
        p.index = 0;
        p.pos = 0;
        p.play = false;
        p.serial++;
        return out(p.queue[0]!);
      }
      return out(null);
    }
    case "next-up": {
      if (p.queue.length === 0) {
        p.queue.push(op.entry);
        p.index = 0;
        return out(startAt(p, 0));
      }
      if (cur && cur.song.mid === op.entry.song.mid) {
        p.queue[p.index] = merged(cur, op.entry);
        return out(null);
      }
      placeAfterCurrent(p, op.entry);
      return out(null);
    }
    case "replace": {
      const seen = new Set<string>();
      const list = op.entries
        .filter((e) => (seen.has(e.song.mid) ? false : (seen.add(e.song.mid), true)))
        .slice(0, QUEUE_MAX);
      if (list.length === 0) return noop();
      p.queue = list;
      p.back = [];
      p.index = 0;
      p.pos = 0;
      p.play = true;
      p.serial++;
      return out(list[0]!);
    }
    case "remove": {
      const at = p.queue.findIndex((item) => item.key === op.key);
      if (at < 0) return noop();
      p.queue.splice(at, 1);
      p.back = (p.back ?? []).filter((k) => k !== op.key);
      if (at < p.index) {
        p.index -= 1;
        return out(null);
      }
      if (at > p.index) return out(null);
      if (p.queue.length === 0) {
        p.index = 0;
        p.pos = 0;
        p.play = false;
        p.serial++;
        return out(null);
      }
      if (at < p.queue.length) {
        p.index = at;
        p.pos = 0;
        p.serial++;
        return out(p.play ? p.queue[at]! : null);
      }
      p.index = p.queue.length - 1;
      p.pos = 0;
      p.play = false;
      p.serial++;
      return out(null);
    }
    case "clear": {
      if (!op.all) {
        if (p.queue.length <= 1) return noop();
        p.queue = cur ? [cur] : [];
        p.index = 0;
        p.back = [];
        return out(null);
      }
      if (p.queue.length === 0) return noop();
      p.queue = [];
      p.index = 0;
      p.pos = 0;
      p.play = false;
      p.back = [];
      p.serial++;
      return out(null);
    }
    case "reorder": {
      const { from, to } = op;
      if (
        !Number.isInteger(from) ||
        !Number.isInteger(to) ||
        from < 0 ||
        to < 0 ||
        from >= p.queue.length ||
        to >= p.queue.length ||
        from === to
      ) {
        return noop();
      }
      const curKey = cur?.key;
      const [moved] = p.queue.splice(from, 1);
      p.queue.splice(to, 0, moved!);
      const at = p.queue.findIndex((item) => item.key === curKey);
      if (at >= 0) p.index = at;
      return out(null);
    }
    case "jump": {
      const at = p.queue.findIndex((item) => item.key === op.key);
      if (at < 0) return noop();
      return out(startAt(p, at));
    }
    case "play": {
      if (!keyOk(op.key)) return noop();
      const secs = cur!.song.seconds;
      if (Number.isFinite(op.pos)) p.pos = clampPos(op.pos!, secs);
      if (secs > 0 && p.pos >= secs - 0.5) {
        p.pos = 0;
        p.serial++;
      }
      p.play = true;
      return out(null);
    }
    case "pause": {
      if (!keyOk(op.key)) return noop();
      if (Number.isFinite(op.pos)) p.pos = clampPos(op.pos!, cur!.song.seconds);
      p.play = false;
      return out(null);
    }
    case "seek": {
      if (!keyOk(op.key) || !Number.isFinite(op.pos)) return noop();
      p.pos = clampPos(op.pos, cur!.song.seconds);
      p.serial++;
      return out(null);
    }
    case "progress": {
      if (!keyOk(op.key) || !Number.isFinite(op.pos)) return noop();
      p.pos = clampPos(op.pos, cur!.song.seconds);
      return out(null);
    }
    case "step": {
      if (!keyOk(op.key)) return noop();
      const n = p.queue.length;
      if (op.dir === "ended" && p.mode === "single") {
        p.pos = 0;
        p.play = true;
        p.serial++;
        return out(null);
      }
      if (p.mode === "shuffle" && n > 1) {
        if (op.dir === "prev") {
          const back = [...(p.back ?? [])];
          while (back.length > 0) {
            const key = back.pop()!;
            const at = p.queue.findIndex((item) => item.key === key);
            if (at >= 0 && at !== p.index) {
              p.back = back;
              p.index = at;
              p.pos = 0;
              p.play = true;
              p.serial++;
              return out(p.queue[at]!);
            }
          }
          p.back = back;
        }
        const to =
          op.to !== undefined &&
          Number.isInteger(op.to) &&
          op.to >= 0 &&
          op.to < n &&
          op.to !== p.index
            ? op.to
            : shuffleNext(p.index, n, rand);
        return out(startAt(p, to));
      }
      if (n === 0) return noop();
      const to = (p.index + n + (op.dir === "prev" ? -1 : 1)) % n;
      if (to === p.index) {
        p.pos = 0;
        p.play = true;
        p.serial++;
        return out(null);
      }
      return out(startAt(p, to));
    }
    case "mode": {
      if (op.mode !== "order" && op.mode !== "shuffle" && op.mode !== "single") return noop();
      p.mode = op.mode;
      p.loop = op.mode === "single";
      return out(null);
    }
  }
}

export function shuffleNext(index: number, n: number, rand: () => number = Math.random): number {
  if (n <= 1) return index;
  const r = Math.floor(rand() * (n - 1));
  return r >= index ? r + 1 : r;
}

function clampPos(pos: number, seconds: number): number {
  return Math.max(0, Math.min(seconds || 9999, pos));
}

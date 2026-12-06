import type { DatabaseSync } from "node:sqlite";

export type PlayTraceEvent = {
  at: number;
  kind: string;
  vis: string;
  detail: string;
};

const KEY = "una_play_trace";
const KEEP = 400;

function read(db: DatabaseSync): PlayTraceEvent[] {
  const row = db.prepare("SELECT value FROM db_meta WHERE key = ?").get(KEY) as
    | { value: string }
    | undefined;
  if (!row) return [];
  try {
    const list = JSON.parse(row.value) as unknown;
    return Array.isArray(list) ? (list as PlayTraceEvent[]) : [];
  } catch {
    return [];
  }
}

export function notePlayTrace(db: DatabaseSync, raw: unknown): number {
  if (!Array.isArray(raw)) return 0;
  const fresh: PlayTraceEvent[] = [];
  for (const item of raw.slice(0, 80)) {
    if (!item || typeof item !== "object") continue;
    const { at, kind, vis, detail } = item as Record<string, unknown>;
    if (typeof kind !== "string" || !/^[a-z_]{1,30}$/.test(kind)) continue;
    fresh.push({
      at: typeof at === "number" && Number.isFinite(at) ? at : Date.now(),
      kind,
      vis: typeof vis === "string" ? vis.slice(0, 12) : "",
      detail: typeof detail === "string" ? detail.slice(0, 160) : "",
    });
  }
  if (fresh.length === 0) return 0;
  const all = [...read(db), ...fresh].slice(-KEEP);
  db.prepare(
    "INSERT INTO db_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  ).run(KEY, JSON.stringify(all));
  return fresh.length;
}

export function recentPlayTrace(db: DatabaseSync): PlayTraceEvent[] {
  return read(db).reverse();
}

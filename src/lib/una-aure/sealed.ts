import type { DatabaseSync } from "node:sqlite";
import { enqueueJob } from "../jobs.ts";
import { nowMs, zonedToMs } from "../time.ts";

export const UNA_SHARE_SEND_KIND = "una_share_send";
export type UnaShareSendPayload = { shareId: number };

export const SEALED_MIN_AHEAD = 60_000;

export function parseDeliverAt(raw: unknown, now = nowMs()): number | null {
  if (typeof raw !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const at = zonedToMs(y, mo, d, h, mi);
  if (!Number.isFinite(at) || at < now + SEALED_MIN_AHEAD || at > now + 400 * 24 * 3600_000) return null;
  return at;
}

export function scheduleSealed(db: DatabaseSync, shareId: number, deliverAt: number) {
  enqueueJob(db, {
    kind: UNA_SHARE_SEND_KIND,
    dedupeKey: `${UNA_SHARE_SEND_KIND}:${shareId}:${deliverAt}`,
    dueAt: deliverAt,
    payload: { shareId } satisfies UnaShareSendPayload,
    maxAttempts: 6,
  });
}

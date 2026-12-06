import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../db.ts";
import { claimNextJob, failJob, finishJob } from "../jobs.ts";
import { nowMs } from "../time.ts";
import { analyzeSongEar, UNA_EAR_KIND, type UnaEarPayload } from "./ear.ts";
import { emitUnaEvent } from "./events.ts";
import { renewMusicAccount } from "./qq.ts";
import { UNA_SHARE_SEND_KIND, type UnaShareSendPayload } from "./sealed.ts";
import { claimSealed, markSealedDelivered } from "./store.ts";

let jobTimer: ReturnType<typeof setInterval> | null = null;
let renewTimer: ReturnType<typeof setInterval> | null = null;
let earBusy = false;
let shareBusy = false;
let abortController: AbortController | null = null;

function isEarPayload(value: unknown): value is UnaEarPayload {
  const p = value as Partial<UnaEarPayload> | null;
  return typeof p?.mid === "string" && p.mid.length >= 4 && typeof p.title === "string";
}

function isSharePayload(value: unknown): value is UnaShareSendPayload {
  return Number.isInteger((value as UnaShareSendPayload | null)?.shareId);
}

/** Runs one due `una_share_send` job if available (exported so tests can step deterministically). */
export function runDueScheduledShares(db: DatabaseSync = getDb(), now = nowMs()): number {
  let delivered = 0;
  for (let i = 0; i < 20; i++) {
    const job = claimNextJob(db, UNA_SHARE_SEND_KIND, now);
    if (!job) break;
    if (!isSharePayload(job.payload)) {
      failJob(db, job, "bad_payload", 0, true, now);
      continue;
    }
    try {
      const ticket = claimSealed(db, job.payload.shareId, now);
      if (ticket) {
        markSealedDelivered(db, ticket.id, now);
        delivered++;
      }
      finishJob(db, job.id);
    } catch (err) {
      failJob(db, job, err instanceof Error ? err.message : "share_send_failed", 60_000, false, now);
    }
  }
  if (delivered > 0) emitUnaEvent("all");
  return delivered;
}

/** Runs at most one `una_ear` job (concurrency = 1). */
export async function runNextEarJob(
  db: DatabaseSync = getDb(),
  signal?: AbortSignal,
): Promise<boolean> {
  if (earBusy) return false;
  const job = claimNextJob(db, UNA_EAR_KIND);
  if (!job) return false;
  if (!isEarPayload(job.payload)) {
    failJob(db, job, "bad_payload", 0, true);
    return true;
  }
  earBusy = true;
  try {
    await analyzeSongEar(db, job.payload, { signal });
    finishJob(db, job.id);
  } catch (err) {
    failJob(db, job, err instanceof Error ? err.message : "ear_failed", 30_000);
  } finally {
    earBusy = false;
  }
  return true;
}

export function startScheduler(): void {
  if (jobTimer) return;
  abortController = new AbortController();
  const signal = abortController.signal;

  jobTimer = setInterval(() => {
    try {
      const db = getDb();
      if (!shareBusy) {
        shareBusy = true;
        try {
          runDueScheduledShares(db);
        } finally {
          shareBusy = false;
        }
      }
      if (!earBusy) {
        void runNextEarJob(db, signal).catch(() => {});
      }
    } catch {
      // Ignore transient scheduler tick errors
    }
  }, 1_500);
  jobTimer.unref();

  renewTimer = setInterval(() => {
    void renewMusicAccount().catch((err) => {
      console.warn("[audimus] QQ 登录态续期检查未通过:", err instanceof Error ? err.message : "unknown");
    });
  }, 15 * 60_000);
  renewTimer.unref();

  // Trigger an initial non-blocking renewal check shortly after startup
  setTimeout(() => {
    if (!signal.aborted) {
      void renewMusicAccount().catch(() => {});
    }
  }, 5_000).unref();
}

export function stopScheduler(): void {
  if (abortController) {
    abortController.abort();
    abortController = null;
  }
  if (jobTimer) {
    clearInterval(jobTimer);
    jobTimer = null;
  }
  if (renewTimer) {
    clearInterval(renewTimer);
    renewTimer = null;
  }
}

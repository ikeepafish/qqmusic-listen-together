import type { DatabaseSync } from "node:sqlite";
import { nowMs } from "./time.ts";

export type EnqueueJobInput = {
  kind: string;
  dedupeKey?: string;
  payload: unknown;
  dueAt?: number;
  expiresAt?: number;
  maxAttempts?: number;
  at?: number;
};

export type ClaimedJob = {
  id: number;
  kind: string;
  payload: unknown;
  attempts: number;
  maxAttempts: number;
};

export const STALE_RUNNING_MS = 10 * 60 * 1000;

/**
 * Whether a job with this dedupe key can still run: pending and not expired, or running and not
 * stale. Read-only, so callers can show a terminal state before the scheduler gets to clean up.
 */
export function hasLiveJob(db: DatabaseSync, dedupeKey: string, now = nowMs()): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM job
        WHERE dedupe_key = ?
          AND ((status = 'pending' AND (expires_at IS NULL OR expires_at > ?))
            OR (status = 'running' AND claimed_at IS NOT NULL AND claimed_at > ?))
        LIMIT 1`,
    )
    .get(dedupeKey, now, now - STALE_RUNNING_MS);
  return Boolean(row);
}

export function enqueueJob(db: DatabaseSync, input: EnqueueJobInput): number | null {
  const at = input.at ?? nowMs();
  const dueAt = input.dueAt ?? at;
  const maxAttempts = input.maxAttempts ?? 3;
  try {
    const res = db
      .prepare(
        `INSERT INTO job (kind, dedupe_key, payload, status, attempts, max_attempts, due_at, expires_at, created_at)
         VALUES (?, ?, ?, 'pending', 0, ?, ?, ?, ?)`,
      )
      .run(
        input.kind,
        input.dedupeKey ?? null,
        JSON.stringify(input.payload),
        maxAttempts,
        dueAt,
        input.expiresAt ?? null,
        at,
      );
    return Number(res.lastInsertRowid);
  } catch (err) {
    // Active dedupe_key already queued or running
    if (err instanceof Error && /UNIQUE constraint failed/i.test(err.message)) {
      return null;
    }
    throw err;
  }
}

export function claimNextJob(db: DatabaseSync, kind: string, now = nowMs()): ClaimedJob | null {
  // Recover stale jobs stuck in running state after crash
  db.prepare(
    `UPDATE job
        SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'pending' END,
            claimed_at = NULL
      WHERE kind = ? AND status = 'running' AND claimed_at IS NOT NULL AND claimed_at <= ?`,
  ).run(kind, now - STALE_RUNNING_MS);

  // Expire outdated jobs
  db.prepare(
    `UPDATE job SET status = 'expired'
      WHERE kind = ? AND status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ?`,
  ).run(kind, now);

  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db
      .prepare(
        `SELECT id, kind, payload, attempts, max_attempts
           FROM job
          WHERE kind = ? AND status = 'pending' AND due_at <= ?
          ORDER BY due_at ASC, id ASC
          LIMIT 1`,
      )
      .get(kind, now) as
      | { id: number; kind: string; payload: string; attempts: number; max_attempts: number }
      | undefined;
    if (!row) {
      db.exec("COMMIT");
      return null;
    }
    const nextAttempts = row.attempts + 1;
    db.prepare(`UPDATE job SET status = 'running', attempts = ?, claimed_at = ? WHERE id = ?`).run(
      nextAttempts,
      now,
      row.id,
    );
    db.exec("COMMIT");
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(row.payload);
    } catch {
      parsed = null;
    }
    return {
      id: row.id,
      kind: row.kind,
      payload: parsed,
      attempts: nextAttempts,
      maxAttempts: row.max_attempts,
    };
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function finishJob(db: DatabaseSync, id: number): void {
  db.prepare(`UPDATE job SET status = 'done', claimed_at = NULL, error = '' WHERE id = ?`).run(id);
}

export function failJob(
  db: DatabaseSync,
  job: ClaimedJob,
  reason: string,
  backoffMs = 30_000,
  giveUp = false,
  now = nowMs(),
): void {
  const errText = reason.slice(0, 500);
  if (giveUp || job.attempts >= job.maxAttempts) {
    db.prepare(`UPDATE job SET status = 'failed', claimed_at = NULL, error = ? WHERE id = ?`).run(
      errText,
      job.id,
    );
    return;
  }
  db.prepare(
    `UPDATE job SET status = 'pending', claimed_at = NULL, due_at = ?, error = ? WHERE id = ?`,
  ).run(now + backoffMs, errText, job.id);
}

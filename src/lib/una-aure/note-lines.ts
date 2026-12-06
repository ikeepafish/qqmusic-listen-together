import type { NoteLine } from "./types.ts";

export function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function noteRuns<T extends { i: number }>(lines: readonly T[]): T[][] {
  const runs: T[][] = [];
  for (const line of [...lines].sort((a, b) => a.i - b.i)) {
    const last = runs.at(-1);
    if (last && line.i === last.at(-1)!.i + 1) last.push(line);
    else runs.push([line]);
  }
  return runs;
}

function runTime(run: readonly { at: number }[]): string {
  return run.length > 1 ? `${fmtSec(run[0]!.at)}–${fmtSec(run.at(-1)!.at)}` : fmtSec(run[0]!.at);
}

export function noteTimes(lines: readonly { i: number; at: number }[]): string {
  return noteRuns(lines).map(runTime).join(" · ");
}

export function noteSpan(lines: readonly NoteLine[]): string {
  return noteRuns(lines)
    .map((run) => `${runTime(run)}「${run.map((l) => l.text.trim()).join(" / ")}」`)
    .join(" ");
}

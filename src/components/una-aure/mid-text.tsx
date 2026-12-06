import type { ReactNode } from "react";
import { midRuns } from "./mid-runs.ts";

/** Lifts Latin/digit runs slightly to align optically with Noto Serif SC midline. */
export function Mid({ children }: { children: string | number | null | undefined }): ReactNode {
  if (children === null || children === undefined) return null;
  const runs = midRuns(String(children));
  return runs.map((r, i) =>
    r.lift ? (
      <span key={i} style={{ position: "relative", top: `-${r.lift}em` }}>
        {r.text}
      </span>
    ) : (
      r.text
    ),
  );
}

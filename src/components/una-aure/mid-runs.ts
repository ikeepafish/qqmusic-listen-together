/** Pure helper for aligning Latin/digit runs vertically with CJK midline (`Mid` + unit tests). */
const RUN = /[A-Za-z0-9\u00C0-\u024F](?:(?:[A-Za-z0-9\u00C0-\u024F'’.,;!?&()\-–—/+%#"“” ]|:)*[A-Za-z0-9\u00C0-\u024F)'’.!?%"”])?/g;
const LOWER = /[a-z\u00DF-\u00FF]/g;
const UPPER = /[A-Z0-9\u00C0-\u00DE]/g;

export const MID_LIFT = { lower: 0.154, upper: 0.05 } as const;

export function midLift(run: string): number {
  if (!/[A-Za-z0-9\u00C0-\u024F]/.test(run)) return 0;
  const lower = run.match(LOWER)?.length ?? 0;
  const upper = run.match(UPPER)?.length ?? 0;
  return lower > upper ? MID_LIFT.lower : MID_LIFT.upper;
}

export function midRuns(text: string): { text: string; lift: number }[] {
  const out: { text: string; lift: number }[] = [];
  let last = 0;
  for (const m of text.matchAll(RUN)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ text: text.slice(last, at), lift: 0 });
    out.push({ text: m[0], lift: midLift(m[0]) });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), lift: 0 });
  return out;
}

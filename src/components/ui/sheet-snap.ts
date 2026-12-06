export const FULL_TOP_GAP = 8;
export const SHEET_INSET = 10;
export const SHEET_MIN = 140;
export const FLING = 0.4;
export const FLING_DRAG = 40;
export const HALF_RATIO = 0.52;
export const STICK = 28;
export const SNAP = 64;

export function sheetHalf(viewport: number): number {
  return Math.round(viewport * HALF_RATIO);
}

export function unstick(height: number, detents: readonly number[]): number {
  let raw = height;
  for (const detent of detents) {
    if (height > detent) raw += STICK;
    else if (height < detent) raw -= STICK;
  }
  return raw;
}

export function stick(raw: number, detents: readonly number[]): number {
  let shift = 0;
  for (const detent of detents) {
    const center = unstick(detent, detents);
    if (Math.abs(raw - center) <= STICK) return detent;
    shift += raw > center ? STICK : -STICK;
  }
  return raw - shift;
}

export function sheetMax(viewport: number, safeTop: number): number {
  return Math.round(viewport - safeTop - FULL_TOP_GAP - SHEET_INSET);
}

export function cardDetents(natural: number, half: number, max: number): number[] {
  return natural <= half ? [Math.min(natural, max)] : [half, max];
}

export function fingerSpeed(recent: readonly { y: number; t: number }[], now: number): number {
  const first = recent[0];
  const last = recent[recent.length - 1];
  if (!first || !last || now - last.t > 80 || last.t - first.t < 1) return 0;
  return (last.y - first.y) / (last.t - first.t);
}

export function releaseSheet(input: {
  height: number;
  start: number;
  velocity: number;
  max: number;
  detents: readonly number[];
  travel?: number;
  snap?: boolean;
}): number | "close" {
  const { height, start, velocity, max, detents } = input;
  const travel = input.travel ?? height - start;
  const sorted = [...detents].sort((a, b) => a - b);
  const lowest = sorted[0] ?? max;
  if (input.snap ? height < lowest - Math.min(120, lowest / 3) : height < SHEET_MIN) return "close";
  if (velocity < -FLING && travel > FLING_DRAG) {
    return Math.min(max, sorted.find((detent) => detent > height + 1) ?? max);
  }
  if (velocity > FLING && -travel > FLING_DRAG) {
    const below = sorted.filter((detent) => detent < height - 1).pop();
    return below === undefined ? "close" : below;
  }
  if (input.snap) {
    const nearest = sorted.reduce(
      (best, detent) => (Math.abs(height - detent) < Math.abs(height - best) ? detent : best),
      lowest,
    );
    return Math.min(max, nearest);
  }
  const near = detents.find((detent) => Math.abs(height - detent) <= SNAP);
  return Math.min(max, near ?? Math.round(height));
}

import { UA_DEFAULT, UA_EMPTY, type Ground, type HSL } from "./look.ts";

export type CoverPalette = { day: Ground; night: Ground; dayImage: string | null };

function rgbToHsl(r: number, g: number, b: number): HSL {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hexToHsl(hex: string): HSL {
  const n = parseInt(hex.slice(1), 16);
  return rgbToHsl((n >> 16) & 255, (n >> 8) & 255, n & 255);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const BLOBS = 5;

export function coverSwatches(data: ArrayLike<number>): HSL[] {
  const bins = Array.from({ length: 18 }, () => ({ n: 0, r: 0, g: 0, b: 0 }));
  let total = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3]! < 128) continue;
    total += 1;
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const [h, s, l] = rgbToHsl(r, g, b);
    if (s < 0.15 || l < 0.12 || l > 0.92) continue;
    const bin = bins[Math.min(17, Math.floor(h * 18))]!;
    bin.n += 1;
    bin.r += r;
    bin.g += g;
    bin.b += b;
  }
  if (total === 0) return [];
  return bins
    .filter((bin) => bin.n / total >= 0.03)
    .map((bin) => ({ n: bin.n, hsl: rgbToHsl(bin.r / bin.n, bin.g / bin.n, bin.b / bin.n) }))
    .filter(({ hsl: [h, s, l] }) => !(h > 0.02 && h < 0.14 && s < 0.5 && l < 0.55))
    .sort((a, b) => b.n - a.n)
    .slice(0, BLOBS)
    .map((x) => x.hsl);
}

export function paletteFromSwatches(swatches: HSL[]): CoverPalette {
  const ground = (night: boolean): Ground => {
    if (swatches.length === 0) {
      const empty = hexToHsl(night ? UA_EMPTY.night : UA_EMPTY.day);
      return { base: night ? [empty[0], 0.3, 0.17] : [empty[0], 0.25, 0.95], blobs: Array.from({ length: BLOBS }, () => empty) };
    }
    const blobs = Array.from({ length: BLOBS }, (_, i): HSL => {
      const [h, s, l] = swatches[i % swatches.length]!;
      const S = Math.min(s * 0.85, 0.62);
      return [h, S, night ? clamp(l * 0.7, 0.26, 0.4) : clamp(0.78 + l * 0.06, 0.79, 0.86)];
    });
    const hue = swatches[0]![0];
    return { base: night ? [hue, 0.3, 0.17] : [hue, 0.25, 0.95], blobs };
  };
  return { day: ground(false), night: ground(true), dayImage: null };
}

export function paletteFromPixels(data: ArrayLike<number>): CoverPalette {
  return paletteFromSwatches(coverSwatches(data));
}

export const DEFAULT_PALETTE: CoverPalette = (() => {
  const blobs = UA_DEFAULT.blobs.map(hexToHsl);
  const night = paletteFromSwatches(blobs).night;
  return { day: { base: hexToHsl(UA_DEFAULT.base), blobs }, night, dayImage: null };
})();

export const DAY_W = 120;
export const DAY_H = 260;

export function boxBlur(data: Uint8ClampedArray, w: number, h: number, r: number, passes = 3): void {
  const buf = new Float32Array(w * h * 4);
  for (let i = 0; i < data.length; i++) buf[i] = data[i]!;
  const tmp = new Float32Array(buf.length);
  const span = 2 * r + 1;
  const run = (src: Float32Array, dst: Float32Array, len: number, lines: number, at: (line: number, k: number) => number) => {
    for (let line = 0; line < lines; line++) {
      for (let c = 0; c < 4; c++) {
        const px = (k: number) => src[at(line, Math.min(len - 1, Math.max(0, k))) + c]!;
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += px(k);
        for (let k = 0; k < len; k++) {
          dst[at(line, k) + c] = sum / span;
          sum += px(k + r + 1) - px(k - r);
        }
      }
    }
  };
  for (let p = 0; p < passes; p++) {
    run(buf, tmp, w, h, (y, x) => (y * w + x) * 4);
    run(tmp, buf, h, w, (x, y) => (y * w + x) * 4);
  }
  for (let i = 0; i < data.length; i++) data[i] = buf[i]!;
}

function rgbToHsv(r: number, g: number, b: number): HSL {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [h / 6, max === 0 ? 0 : d / max, max / 255];
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  const [r, g, b] = [
    [v, t, p],
    [q, v, p],
    [p, v, t],
    [p, q, v],
    [t, p, v],
    [v, p, q],
  ][((i % 6) + 6) % 6]!;
  return [r * 255, g * 255, b * 255];
}

export function pastelPixels(data: ArrayLike<number>): Uint8ClampedArray<ArrayBuffer> {
  const n = Math.floor(data.length / 4);
  const out = new Uint8ClampedArray(n * 4);
  if (n === 0) return out;
  const hsv: HSL[] = [];
  let sumV = 0;
  for (let i = 0; i < n; i++) {
    const c = rgbToHsv(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!);
    hsv.push(c);
    sumV += c[2];
  }
  const meanV = sumV / n;
  for (let i = 0; i < n; i++) {
    const [h, s, v] = hsv[i]!;
    const [r, g, b] = hsvToRgb(h, clamp(s * 0.22, 0.04, 0.13), clamp(0.955 + (v - meanV) * 0.08, 0.92, 0.985));
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = 255;
  }
  return out;
}

export function dayGroundPixels(data: ArrayLike<number>, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
  const buf = Uint8ClampedArray.from(data);
  boxBlur(buf, w, h, Math.round(w * 0.1), 3);
  return pastelPixels(buf);
}

function dayImageFrom(img: HTMLImageElement): string | null {
  const tiny = document.createElement("canvas");
  tiny.width = 24;
  tiny.height = 24;
  const tctx = tiny.getContext("2d");
  if (!tctx) return null;
  tctx.imageSmoothingEnabled = true;
  tctx.imageSmoothingQuality = "high";
  tctx.drawImage(img, 0, 0, 24, 24);
  const canvas = document.createElement("canvas");
  canvas.width = DAY_W;
  canvas.height = DAY_H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(tiny, (DAY_W - DAY_H) / 2, 0, DAY_H, DAY_H);
  const px = dayGroundPixels(ctx.getImageData(0, 0, DAY_W, DAY_H).data, DAY_W, DAY_H);
  ctx.putImageData(new ImageData(px, DAY_W, DAY_H), 0, 0);
  return canvas.toDataURL("image/png");
}

const cache = new Map<string, CoverPalette>();

export function extractCoverPalette(url: string): Promise<CoverPalette> {
  if (!url) return Promise.resolve(DEFAULT_PALETTE);
  const hit = cache.get(url);
  if (hit) return Promise.resolve(hit);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      try {
        const size = 48;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(DEFAULT_PALETTE);
        ctx.drawImage(img, 0, 0, size, size);
        let dayImage: string | null = null;
        try {
          dayImage = dayImageFrom(img);
        } catch {
          dayImage = null;
        }
        const palette = { ...paletteFromPixels(ctx.getImageData(0, 0, size, size).data), dayImage };
        cache.set(url, palette);
        resolve(palette);
      } catch {
        resolve(DEFAULT_PALETTE);
      }
    };
    img.onerror = () => resolve(DEFAULT_PALETTE);
    img.src = url;
  });
}

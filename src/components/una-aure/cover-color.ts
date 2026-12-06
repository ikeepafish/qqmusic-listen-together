import { UA_DEFAULT, UA_EMPTY, type Ground, type HSL } from "./look.ts";

export type CoverPalette = { day: Ground; night: Ground };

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
      return {
        base: night ? [empty[0], 0.3, 0.17] : [empty[0], 0.25, 0.95],
        blobs: Array.from({ length: BLOBS }, () => empty),
      };
    }
    const blobs = Array.from({ length: BLOBS }, (_, i): HSL => {
      const [h, s, l] = swatches[i % swatches.length]!;
      const S = Math.min(s * 0.85, 0.62);
      return [h, S, night ? clamp(l * 0.7, 0.26, 0.4) : clamp(0.78 + l * 0.06, 0.79, 0.86)];
    });
    const hue = swatches[0]![0];
    return { base: night ? [hue, 0.3, 0.17] : [hue, 0.25, 0.95], blobs };
  };
  return { day: ground(false), night: ground(true) };
}

export function paletteFromPixels(data: ArrayLike<number>): CoverPalette {
  return paletteFromSwatches(coverSwatches(data));
}

export const DEFAULT_PALETTE: CoverPalette = (() => {
  const blobs = UA_DEFAULT.blobs.map(hexToHsl);
  const night = paletteFromSwatches(blobs).night;
  return { day: { base: hexToHsl(UA_DEFAULT.base), blobs }, night };
})();

const cache = new Map<string, CoverPalette>();

export function extractCoverPalette(url: string): Promise<CoverPalette> {
  if (!url || typeof document === "undefined") return Promise.resolve(DEFAULT_PALETTE);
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
        const palette = paletteFromPixels(ctx.getImageData(0, 0, size, size).data);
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

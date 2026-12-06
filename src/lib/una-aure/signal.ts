import { spawn } from "node:child_process";

export type SignalSegment = {
  start: number;
  end: number;
  energy: number;
  mood: string;
};

export type SignalSummary = {
  duration: number;
  bpm: number;
  key: string;
  onsetDensity: number;
  bands: { low: number; mid: number; high: number };
  energyCurve: number[];
  segments: SignalSegment[];
  brief: string;
};

const SAMPLE_RATE = 22050;
const PITCH_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
// Krumhansl-Schmuckler major/minor pitch-class profiles
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/**
 * Decodes local audio file into 22050Hz mono Float32 PCM (up to 10 minutes) using optional system `ffmpeg`.
 * If `ffmpeg` is not installed, rejects so `ear.ts` gracefully falls back without failing playback.
 */
export function decodeMonoPcm(filePath: string, signal?: AbortSignal): Promise<Float32Array> {
  const bin = process.env.FFMPEG_PATH?.trim() || "ffmpeg";
  return new Promise((resolve, reject) => {
    const child = spawn(
      bin,
      ["-v", "error", "-i", filePath, "-t", "600", "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "f32le", "pipe:1"],
      { stdio: ["ignore", "pipe", "pipe"], signal },
    );
    const chunks: Buffer[] = [];
    let total = 0;
    let errText = "";
    child.stdout.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      total += chunk.length;
    });
    child.stderr.on("data", (chunk: Buffer) => {
      errText += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0 || total < 4) {
        reject(new Error(`ffmpeg decode failed (${code}): ${errText.slice(0, 120)}`));
        return;
      }
      const buf = Buffer.concat(chunks, total);
      const count = Math.floor(buf.length / 4);
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) out[i] = buf.readFloatLE(i * 4);
      resolve(out);
    });
  });
}

function goertzelEnergy(samples: Float32Array, offset: number, len: number, freq: number): number {
  const omega = (2 * Math.PI * freq) / SAMPLE_RATE;
  const coeff = 2 * Math.cos(omega);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < len; i++) {
    const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (len - 1));
    s0 = samples[offset + i]! * win + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2);
}

function pearson(a: readonly number[], b: readonly number[]): number {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i]!;
    mb += b[i]!;
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i]! - ma;
    const y = b[i]! - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** Computes BPM, key, onset density, 3-band balance, energy curve, and mood sections in pure TypeScript. */
export function analyzePcm(pcm: Float32Array): SignalSummary {
  const duration = Math.round(pcm.length / SAMPLE_RATE);
  if (duration < 2) {
    return {
      duration,
      bpm: 0,
      key: "未知",
      onsetDensity: 0,
      bands: { low: 33, mid: 34, high: 33 },
      energyCurve: [],
      segments: [],
      brief: "片段较短",
    };
  }

  const hop = 1024;
  const frameCount = Math.floor(pcm.length / hop);
  const env = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    let sum = 0;
    const base = f * hop;
    for (let i = 0; i < hop; i++) {
      const v = pcm[base + i]!;
      sum += v * v;
    }
    env[f] = Math.sqrt(sum / hop);
  }

  const onset = new Float32Array(frameCount);
  let onsetMean = 0;
  for (let f = 1; f < frameCount; f++) {
    const diff = env[f]! - env[f - 1]!;
    onset[f] = diff > 0 ? diff : 0;
    onsetMean += onset[f]!;
  }
  onsetMean /= Math.max(1, frameCount);
  const thresh = onsetMean * 2.1;
  let peaks = 0;
  for (let f = 1; f < frameCount - 1; f++) {
    if (onset[f]! > thresh && onset[f]! >= onset[f - 1]! && onset[f]! > onset[f + 1]!) peaks++;
  }
  const onsetDensity = Math.round((peaks / Math.max(1, duration)) * 10) / 10;

  const fps = SAMPLE_RATE / hop;
  const minLag = Math.max(2, Math.floor((60 / 180) * fps));
  const maxLag = Math.min(frameCount - 2, Math.ceil((60 / 60) * fps));
  let bestLag = Math.round((60 / 100) * fps);
  let bestCorr = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    const limit = Math.min(frameCount - lag, 2400);
    for (let i = 0; i < limit; i++) corr += onset[i]! * onset[i + lag]!;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }
  const bpm = Math.min(180, Math.max(60, Math.round((60 * fps) / Math.max(1, bestLag))));

  const winLen = 2048;
  const sampleFrames = Math.min(36, Math.max(8, Math.floor(pcm.length / (winLen * 4))));
  const step = Math.max(winLen, Math.floor((pcm.length - winLen) / sampleFrames));
  let lowE = 0;
  let midE = 0;
  let highE = 0;
  const chroma = new Float64Array(12);
  const lowFreqs = [70, 120, 190];
  const midFreqs = [350, 700, 1300];
  const highFreqs = [2800, 4800, 7500];

  for (let s = 0; s < sampleFrames; s++) {
    const off = Math.min(pcm.length - winLen, s * step);
    if (off < 0) break;
    for (const f of lowFreqs) lowE += goertzelEnergy(pcm, off, winLen, f);
    for (const f of midFreqs) midE += goertzelEnergy(pcm, off, winLen, f);
    for (const f of highFreqs) highE += goertzelEnergy(pcm, off, winLen, f);
    for (let p = 0; p < 12; p++) {
      const f1 = 130.8128 * Math.pow(2, p / 12);
      const f2 = f1 * 2;
      chroma[p] += goertzelEnergy(pcm, off, winLen, f1) + goertzelEnergy(pcm, off, winLen, f2);
    }
  }
  const totalBand = lowE + midE + highE || 1;
  const bands = {
    low: Math.round((lowE / totalBand) * 100),
    mid: Math.round((midE / totalBand) * 100),
    high: Math.max(0, 100 - Math.round((lowE / totalBand) * 100) - Math.round((midE / totalBand) * 100)),
  };

  let bestKey = "C 大调";
  let bestKeyScore = -Infinity;
  const chromaArr = Array.from(chroma);
  for (let shift = 0; shift < 12; shift++) {
    const rotated = chromaArr.map((_, i) => chromaArr[(i + shift) % 12]!);
    const maj = pearson(rotated, MAJOR_PROFILE);
    if (maj > bestKeyScore) {
      bestKeyScore = maj;
      bestKey = `${PITCH_NAMES[shift]} 大调`;
    }
    const min = pearson(rotated, MINOR_PROFILE);
    if (min > bestKeyScore) {
      bestKeyScore = min;
      bestKey = `${PITCH_NAMES[shift]} 小调`;
    }
  }

  const secEnergy: number[] = [];
  let maxSec = 1e-6;
  for (let sec = 0; sec < duration; sec++) {
    const start = sec * SAMPLE_RATE;
    const end = Math.min(pcm.length, start + SAMPLE_RATE);
    let sum = 0;
    for (let i = start; i < end; i++) sum += pcm[i]! * pcm[i]!;
    const rms = Math.sqrt(sum / Math.max(1, end - start));
    secEnergy.push(rms);
    if (rms > maxSec) maxSec = rms;
  }
  const energyCurve = secEnergy.map((v) => Math.round((v / maxSec) * 100) / 100);

  const segCount = Math.max(3, Math.min(7, Math.round(duration / 35)));
  const segLen = Math.max(10, Math.round(duration / segCount));
  const segments: SignalSegment[] = [];
  for (let i = 0; i < segCount; i++) {
    const start = i * segLen;
    const end = i === segCount - 1 ? duration : Math.min(duration, (i + 1) * segLen);
    if (start >= end) break;
    const slice = energyCurve.slice(start, end);
    const avg = slice.reduce((a, b) => a + b, 0) / Math.max(1, slice.length);
    const prevAvg = segments.length > 0 ? segments[segments.length - 1]!.energy : avg;
    let mood = "铺陈平稳";
    if (i === 0 && avg < 0.45) mood = "前奏轻柔缓缓铺开";
    else if (i === segCount - 1 && avg < 0.45) mood = "尾声慢慢收轻变空";
    else if (avg >= 0.72) mood = "情绪饱满推向高潮";
    else if (avg - prevAvg >= 0.16) mood = "层次抬升慢慢变满";
    else if (prevAvg - avg >= 0.16) mood = "乐器收住留出呼吸";
    else if (avg < 0.38) mood = "人声贴近背景很空";
    segments.push({ start, end, energy: Math.round(avg * 100) / 100, mood });
  }

  const pace = bpm >= 125 ? "节奏偏快" : bpm <= 82 ? "节奏偏慢舒缓" : "节奏适中";
  const texture =
    bands.low >= 45 ? "低频厚实有包裹感" : bands.high >= 38 ? "音色通透明亮" : "中频人声突出温暖";
  const brief = `${pace}，${texture}，${segments[0]?.mood || "层次清晰"}`;

  return { duration, bpm, key: bestKey, onsetDensity, bands, energyCurve, segments, brief };
}

export async function analyzeSignalFile(filePath: string, signal?: AbortSignal): Promise<SignalSummary> {
  const pcm = await decodeMonoPcm(filePath, signal);
  return analyzePcm(pcm);
}

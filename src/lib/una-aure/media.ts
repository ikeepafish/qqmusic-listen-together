import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, utimesSync } from "node:fs";
import { open, rename, unlink, type FileHandle } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { dbPath } from "../db.ts";
import { safeStream, type SafeStream, type SafeStreamOptions } from "../net.ts";
import { detail, playableSource, type SourceLink } from "./qq.ts";

const DISK_CAPACITY = 2 * 1024 * 1024 * 1024;
const PER_SONG_MAX = 40 * 1024 * 1024;
const AHEAD = 1024 * 1024;
const MAX_DOWNLOADS = 4;
const CHUNK = 64 * 1024;

export type CachedAudio = {
  path: string;
  type: string;
  size: number;
};

type Download = {
  mid: string;
  path: string;
  type: string;
  total: number;
  written: number;
  done: boolean;
  error: Error | null;
  link: SourceLink | null;
  head: Promise<void>;
  whole: Promise<CachedAudio>;
  waiters: Set<() => void>;
};

const downloads = new Map<string, Download>();

type Deps = {
  resolve: (mid: string, fresh: boolean) => Promise<SourceLink>;
  stream: (url: string, options: SafeStreamOptions) => Promise<SafeStream>;
};

const realDeps: Deps = {
  resolve: async (mid, fresh) => playableSource(await detail(mid), fresh),
  stream: safeStream,
};

let deps: Deps = realDeps;

export function _setMediaDepsForTest(next?: Partial<Deps>) {
  deps = next ? { ...realDeps, ...next } : realDeps;
  downloads.clear();
}

export function cacheDir(): string {
  const dir = join(dirname(dbPath()), "audio-cache");
  mkdirSync(dir, { recursive: true });
  return dir;
}

function safeMid(mid: string): string {
  if (!/^[A-Za-z0-9]{4,32}$/.test(mid)) throw Error("歌曲编号有误");
  return mid;
}

const EXT_TYPE = [
  ["mp3", "audio/mpeg"],
  ["m4a", "audio/mp4"],
] as const;

function findExisting(mid: string): CachedAudio | null {
  const dir = cacheDir();
  for (const [ext, type] of EXT_TYPE) {
    const p = join(dir, `${mid}.${ext}`);
    if (existsSync(p)) {
      const st = statSync(p);
      if (st.size > 0) {
        const now = new Date();
        try {
          utimesSync(p, now, now);
        } catch {
          // Ignore read-only fs
        }
        return { path: p, type, size: st.size };
      }
    }
  }
  return null;
}

function evictDisk(incomingBytes: number) {
  const dir = cacheDir();
  const entries = readdirSync(dir)
    .filter((name) => /\.(mp3|m4a)$/.test(name))
    .map((name) => {
      const p = join(dir, name);
      try {
        const st = statSync(p);
        return { path: p, size: st.size, mtime: st.mtimeMs };
      } catch {
        return null;
      }
    })
    .filter((x): x is { path: string; size: number; mtime: number } => x !== null)
    .sort((a, b) => a.mtime - b.mtime);

  let used = entries.reduce((sum, e) => sum + e.size, 0);
  for (const entry of entries) {
    if (used + incomingBytes <= DISK_CAPACITY) break;
    try {
      unlinkSync(entry.path);
      used -= entry.size;
    } catch {
      // Skip locked file
    }
  }
}

function notify(d: Download) {
  const list = [...d.waiters];
  d.waiters.clear();
  for (const fn of list) fn();
}

function nextWrite(d: Download): Promise<void> {
  return new Promise((resolve) => d.waiters.add(resolve));
}

function startDownload(mid: string): Download {
  const running = downloads.get(mid);
  if (running) return running;
  if (downloads.size >= MAX_DOWNLOADS) throw new BusyError();
  const partPath = join(cacheDir(), `${mid}.${randomUUID()}.part`);
  let headDone!: () => void;
  const d: Download = {
    mid,
    path: partPath,
    type: "audio/mpeg",
    total: 0,
    written: 0,
    done: false,
    error: null,
    link: null,
    head: new Promise<void>((resolve) => {
      headDone = resolve;
    }),
    whole: Promise.resolve(null as unknown as CachedAudio),
    waiters: new Set(),
  };
  downloads.set(mid, d);
  d.whole = runDownload(d, headDone).finally(() => {
    downloads.delete(mid);
    headDone();
    notify(d);
  });
  d.whole.catch(() => {});
  return d;
}

class BusyError extends Error {
  constructor() {
    super("音源正在准备");
  }
}

async function runDownload(d: Download, headDone: () => void): Promise<CachedAudio> {
  let fh: FileHandle | null = null;
  try {
    d.link = await deps.resolve(d.mid, false);
    d.type = d.link.type;
    fh = await open(d.path, "w");
    for (let attempt = 0; attempt < 4; attempt++) {
      const stream = await deps.stream(d.link.url, {
        credentialed: false,
        headers: {
          Referer: "https://y.qq.com/",
          ...(d.written ? { Range: `bytes=${d.written}-` } : {}),
        },
        maxBytes: PER_SONG_MAX,
        idleTimeoutMs: 15000,
      });
      try {
        if ([403, 404].includes(stream.status) && attempt === 0 && !d.written) {
          d.link = await deps.resolve(d.mid, true);
          d.type = d.link.type;
          continue;
        }
        if (d.written ? stream.status !== 206 : stream.status !== 200) throw Error("音源没有接受请求");
        if (!d.total) {
          const size = Number(stream.headers["content-length"]);
          if (Number.isSafeInteger(size) && size > 0) {
            if (size > PER_SONG_MAX) throw Error("音频长度异常");
            d.total = size;
            evictDisk(size);
          }
          headDone();
        }
        for await (const chunk of stream.body) {
          if (d.total && d.written + chunk.length > d.total) throw Error("音频长度异常");
          if (!d.total && d.written + chunk.length > PER_SONG_MAX) throw Error("音频长度异常");
          await fh.write(chunk, 0, chunk.length, d.written);
          d.written += chunk.length;
          notify(d);
        }
        if (!d.total || d.written === d.total) break;
      } catch (err) {
        if (attempt === 3) throw err;
      } finally {
        stream.close();
      }
      if (attempt === 3) throw Error("音频连接中断");
    }
    if (d.total && d.written !== d.total) throw Error("音频连接中断");
    if (!d.written) throw Error("音频是空的");
    await fh.close();
    fh = null;
    const finalPath = join(cacheDir(), `${d.mid}.${d.link.ext}`);
    if (!d.total) evictDisk(d.written);
    await rename(d.path, finalPath);
    d.path = finalPath;
    d.total = d.written;
    d.done = true;
    return { path: finalPath, type: d.type, size: d.written };
  } catch (err) {
    d.error = err instanceof Error ? err : Error(String(err));
    if (fh) await fh.close().catch(() => {});
    await unlink(d.path).catch(() => {});
    throw d.error;
  }
}

export function ensureCachedFile(mid: string): Promise<CachedAudio> {
  const clean = safeMid(mid);
  const hit = findExisting(clean);
  if (hit) return Promise.resolve(hit);
  try {
    return startDownload(clean).whole;
  } catch (err) {
    return Promise.reject(err);
  }
}

export function byteRange(length: number, header: string | null) {
  if (!header) return { start: 0, end: length - 1 };
  const m = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!m || !(m[1] || m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, length - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(length - 1, Number(m[2])) : length - 1;
  return start > end || start >= length ? null : { start, end };
}

function headersFor(
  type: string,
  start: number,
  end: number,
  total: number,
  ranged: boolean,
): Record<string, string> {
  return {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Content-Length": String(end - start + 1),
    "Cache-Control": "private, max-age=86400",
    ...(ranged ? { "Content-Range": `bytes ${start}-${end}/${total}` } : {}),
  };
}

function fileBody(path: string, start: number, end: number, d: Download | null): ReadableStream<Uint8Array> {
  let fh: FileHandle | null = null;
  let offset = start;
  let closed = false;
  const close = async () => {
    closed = true;
    const h = fh;
    fh = null;
    if (h) await h.close().catch(() => {});
  };
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (!fh) {
          try {
            fh = await open(d ? d.path : path, "r");
          } catch (err) {
            if (!d) throw err;
            await d.whole.catch(() => {});
            fh = await open(d.path, "r");
          }
        }
        while (d && !d.done && offset >= d.written) {
          if (d.error) throw d.error;
          await nextWrite(d);
          if (closed) return;
        }
        if (d?.error && offset >= d.written) throw d.error;
        const want = Math.min(CHUNK, end - offset + 1, d && !d.done ? d.written - offset : Infinity);
        const buf = Buffer.alloc(want);
        const { bytesRead } = await fh.read(buf, 0, want, offset);
        if (bytesRead <= 0) throw Error("音频读不到");
        offset += bytesRead;
        controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, bytesRead));
        if (offset > end) {
          controller.close();
          await close();
        }
      } catch (err) {
        controller.error(err);
        await close();
      }
    },
    async cancel() {
      await close();
    },
  });
}

async function forwardBody(d: Download, start: number, end: number): Promise<ReadableStream<Uint8Array>> {
  const stream = await deps.stream(d.link!.url, {
    credentialed: false,
    headers: { Referer: "https://y.qq.com/", Range: `bytes=${start}-${end}` },
    maxBytes: end - start + 1,
    idleTimeoutMs: 15000,
  });
  if (stream.status !== 206) {
    stream.close();
    throw Error("音源没有接受分段请求");
  }
  const it = stream.body[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await it.next();
        if (next.done) {
          controller.close();
          stream.close();
        } else {
          controller.enqueue(
            new Uint8Array(next.value.buffer, next.value.byteOffset, next.value.length),
          );
        }
      } catch (err) {
        controller.error(err);
        stream.close();
      }
    },
    cancel() {
      stream.close();
    },
  });
}

export async function serve(mid: string, range: string | null): Promise<Response> {
  const clean = safeMid(mid);
  const cached = findExisting(clean);
  if (cached) return serveFile(cached, range);

  let d: Download;
  try {
    d = startDownload(clean);
  } catch (err) {
    if (err instanceof BusyError) {
      return new Response(null, { status: 503, headers: { "Retry-After": "2" } });
    }
    throw err;
  }
  await d.head;
  if (d.error) throw d.error;
  if (!d.total || d.done) return serveFile(await d.whole, range);

  const bounds = byteRange(d.total, range);
  if (!bounds) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${d.total}` } });
  }
  const headers = headersFor(d.type, bounds.start, bounds.end, d.total, Boolean(range));
  const status = range ? 206 : 200;
  if (bounds.start <= d.written + AHEAD) {
    return new Response(fileBody(d.path, bounds.start, bounds.end, d), { status, headers });
  }
  return new Response(await forwardBody(d, bounds.start, bounds.end), { status, headers });
}

function serveFile(file: CachedAudio, range: string | null): Response {
  const bounds = byteRange(file.size, range);
  if (!bounds) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.size}` } });
  }
  return new Response(fileBody(file.path, bounds.start, bounds.end, null), {
    status: range ? 206 : 200,
    headers: headersFor(file.type, bounds.start, bounds.end, file.size, Boolean(range)),
  });
}

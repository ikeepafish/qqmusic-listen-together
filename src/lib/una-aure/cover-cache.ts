import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, utimesSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { dbPath } from "../db.ts";

const CAPACITY = 200 * 1024 * 1024;

function dir(): string {
  const d = join(dirname(dbPath()), "covers-cache");
  mkdirSync(d, { recursive: true });
  return d;
}

function fileOf(kind: string, mid: string): string {
  if (!/^[A-Za-z0-9]{4,40}$/.test(kind) || !/^[A-Za-z0-9]{4,32}$/.test(mid)) {
    throw Error("封面编号有误");
  }
  return join(dir(), `${kind}-${mid}.jpg`);
}

export async function readCover(kind: string, mid: string): Promise<Uint8Array | null> {
  const p = fileOf(kind, mid);
  if (!existsSync(p)) return null;
  try {
    const now = new Date();
    utimesSync(p, now, now);
  } catch {
    // Ignore read-only fs
  }
  return new Uint8Array(await readFile(p));
}

let writes = 0;

export async function writeCover(kind: string, mid: string, bytes: Uint8Array): Promise<void> {
  const p = fileOf(kind, mid);
  const tmp = `${p}.${randomUUID()}.part`;
  await writeFile(tmp, bytes);
  await rename(tmp, p);
  if (++writes % 50 === 1) evict();
}

function evict() {
  const d = dir();
  const files = readdirSync(d)
    .filter((n) => n.endsWith(".jpg"))
    .map((n) => {
      try {
        const st = statSync(join(d, n));
        return { p: join(d, n), size: st.size, at: st.mtimeMs };
      } catch {
        return null;
      }
    })
    .filter((x): x is { p: string; size: number; at: number } => x !== null)
    .sort((a, b) => a.at - b.at);
  let used = files.reduce((n, f) => n + f.size, 0);
  for (const f of files) {
    if (used <= CAPACITY) break;
    try {
      unlinkSync(f.p);
      used -= f.size;
    } catch {
      // Skip locked file
    }
  }
}

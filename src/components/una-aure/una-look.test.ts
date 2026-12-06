import assert from "node:assert/strict";
import test from "node:test";
import { coverSwatches, paletteFromPixels } from "./cover-color.ts";
import { lyricLines } from "./lyric-lines.ts";
import { MID_LIFT, midRuns } from "./mid-runs.ts";
import { searchWithin } from "./search-within.ts";

const fill = (n: number, rgb: [number, number, number]) => Array.from({ length: n }, () => [...rgb, 255]).flat();

test("lyricLines strips leading title/artist and credit lines while keeping body lyrics", () => {
  const at = (text: string, i: number) => ({ at: i, text });
  const lines = [
    "Paper Moon - Demo Artist",
    "词：某某",
    "曲:某某",
    "编曲：某某",
    "制作人：某某",
    "Hold the light",
    "在那轮纸做的月亮下",
  ].map(at);
  assert.deepEqual(
    lyricLines(lines, "Paper Moon", "Demo Artist").map((l) => l.text),
    ["Hold the light", "在那轮纸做的月亮下"],
  );
});

test("paletteFromPixels extracts top hue bins and maps day/night lightness bounds", () => {
  const p = paletteFromPixels([
    ...fill(600, [169, 198, 221]),
    ...fill(300, [247, 184, 207]),
    ...fill(100, [242, 227, 90]),
  ]);
  assert.equal(p.day.blobs.length, 5);
  for (const [, s, l] of p.day.blobs) {
    assert.ok(l >= 0.79 && l <= 0.86, `day lightness ${l}`);
    assert.ok(s <= 0.62);
  }
  for (const [, , l] of p.night.blobs) assert.ok(l >= 0.26 && l <= 0.4, `night lightness ${l}`);
  const hue = p.day.blobs[0]![0];
  assert.ok(hue > 0.5 && hue < 0.65);
  assert.deepEqual(p.day.blobs[3], p.day.blobs[0]);
  assert.deepEqual(p.day.base, [hue, 0.25, 0.95]);
  assert.deepEqual(p.night.base, [hue, 0.3, 0.17]);
});

test("coverSwatches filters muddy khaki, near-greyscale, and <3% minor bins", () => {
  assert.equal(coverSwatches([...fill(980, [140, 120, 80]), ...fill(20, [200, 40, 50])]).length, 0);
  const grey = paletteFromPixels([...fill(500, [240, 240, 240]), ...fill(500, [20, 20, 20])]);
  assert.equal(new Set(grey.day.blobs.map(String)).size, 1);
  assert.equal(coverSwatches([...fill(900, [140, 120, 80]), ...fill(100, [200, 40, 50])]).length, 1);
});

test("searchWithin filters current page items case-insensitively and deduplicates by mid", () => {
  const song = (mid: string, title: string, artist: string, albumName?: string) => ({
    mid,
    id: 0,
    title,
    artist,
    album: "",
    seconds: 0,
    ...(albumName ? { albumName } : {}),
  });
  const pool = {
    songs: [
      song("a", "Paper Rings", "Demo Singer A", "Lover"),
      song("b", "夜航星", "Demo Singer B", "Starlight"),
      song("a", "Paper Rings", "Demo Singer A", "Lover"),
    ],
    singers: [{ mid: "s1", name: "Demo Singer A" }],
    lists: [{ id: "1", title: "夜里听", dir: 0, count: 3, cover: "" }],
  };
  assert.deepEqual(searchWithin(pool, "paperrings").songs.map((s) => s.mid), ["a"]);
  assert.deepEqual(searchWithin(pool, "lover").songs.map((s) => s.mid), ["a"]);
  assert.deepEqual(searchWithin(pool, "夜航").songs.map((s) => s.mid), ["b"]);
  assert.equal(searchWithin(pool, "demosingera").singers.length, 1);
  assert.equal(searchWithin(pool, "夜里").lists.length, 1);
  assert.equal(searchWithin(pool, "不存在").songs.length, 0);
  assert.equal(searchWithin({}, "x").albums.length, 0);
});

test("midRuns lifts Latin and digit runs to align with CJK midline", () => {
  assert.deepEqual(midRuns("Paper Rings · 周杰伦"), [
    { text: "Paper Rings", lift: MID_LIFT.lower },
    { text: " · 周杰伦", lift: 0 },
  ]);
  assert.deepEqual(midRuns("31h"), [{ text: "31h", lift: MID_LIFT.upper }]);
  assert.deepEqual(midRuns("12.05 21:30 · 睡前听这首"), [
    { text: "12.05 21:30", lift: MID_LIFT.upper },
    { text: " · 睡前听这首", lift: 0 },
  ]);
  assert.deepEqual(midRuns("−3:34"), [
    { text: "−", lift: 0 },
    { text: "3:34", lift: MID_LIFT.upper },
  ]);
});

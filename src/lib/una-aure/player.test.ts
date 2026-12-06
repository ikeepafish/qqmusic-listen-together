import assert from "node:assert/strict";
import test from "node:test";
import { openDatabase } from "../db.ts";
import { byteRange } from "./media.ts";
import { add, control, readPlayer } from "./store.ts";
import type { Entry } from "./types.ts";

test("late progress from previous track key does not overwrite newly switched track", () => {
  const db = openDatabase(":memory:");
  try {
    const entry: Entry = {
      key: "first",
      by: "他",
      song: { id: 1, mid: "abc123", title: "a", artist: "b", seconds: 220, album: "" },
      lyrics: [],
    };
    add(db, entry, true);
    control(db, "progress", "first", 29);
    add(
      db,
      { key: "second", by: "她", song: { id: 2, mid: "def456", title: "c", artist: "d", seconds: 200, album: "" }, lyrics: [] },
      true,
    );
    control(db, "progress", "first", 35);
    assert.equal(readPlayer(db).pos, 0);
    control(db, "pause", "second", 18);
    assert.equal(readPlayer(db).pos, 18);
    assert.equal(readPlayer(db).play, false);
  } finally {
    db.close();
  }
});

test("byteRange handles prefix, suffix, open-ended, and out-of-bounds ranges", () => {
  assert.deepEqual(byteRange(20, "bytes=0-1"), { start: 0, end: 1 });
  assert.deepEqual(byteRange(20, "bytes=-4"), { start: 16, end: 19 });
  assert.deepEqual(byteRange(20, "bytes=12-"), { start: 12, end: 19 });
  assert.equal(byteRange(20, "bytes=20-"), null);
  assert.equal(byteRange(20, "bytes=-0"), null);
});

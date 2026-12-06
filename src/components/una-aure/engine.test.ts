import assert from "node:assert/strict";
import test from "node:test";
import type { Song } from "../../lib/una-aure/types.ts";
import { _resetEngineForTest, borrowUnaAudio, engineState, una } from "./engine.ts";
import { _resetUaNightForTest, getUaNight } from "./night.ts";

const song = (n: number): Song => ({
  mid: `00${n}ABC${n}`,
  id: n,
  title: `Track ${n}`,
  artist: "Demo Artist",
  album: "",
  seconds: 200,
});

test("optimistic pick switches immediately and duplicate queue flashes existing row", () => {
  _resetEngineForTest();
  una.pick(song(1));
  assert.equal(engineState().player.queue.length, 1);
  assert.equal(engineState().player.play, true);
  una.queue(song(2));
  una.queue(song(2));
  assert.equal(engineState().player.queue.length, 2);
  const flash = engineState().flash;
  assert.ok(flash);
  assert.equal(flash.key, engineState().player.queue[1]!.key);
});

test("playAll replaces queue and starts from index 0", () => {
  _resetEngineForTest();
  una.pick(song(9));
  una.playAll([song(1), song(2), song(3)]);
  const p = engineState().player;
  assert.deepEqual(
    p.queue.map((e) => e.song.mid),
    [song(1).mid, song(2).mid, song(3).mid],
  );
  assert.equal(p.index, 0);
  assert.equal(p.play, true);
});

test("switching play mode preserves serial and position", () => {
  _resetEngineForTest();
  una.pick(song(1));
  const before = engineState().player.serial;
  una.mode("shuffle");
  assert.equal(engineState().player.serial, before);
  assert.equal(engineState().player.mode, "shuffle");
});

test("borrowUnaAudio is idempotent when no HTMLAudioElement is attached", () => {
  _resetEngineForTest();
  una.pick(song(1));
  const give = borrowUnaAudio();
  give();
  give();
  assert.equal(engineState().player.play, true);
});

test("getUaNight defaults to false in Node environment without window", () => {
  _resetUaNightForTest();
  assert.equal(getUaNight(), false);
});

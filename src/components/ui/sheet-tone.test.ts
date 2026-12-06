import assert from "node:assert/strict";
import test from "node:test";
import { TONE } from "./palette.ts";
import { cardTone } from "./sheet-tone.ts";

test("cardTone returns default palette when tone is omitted and custom tone when provided", () => {
  assert.deepEqual(cardTone(), {
    title: TONE.rose,
    icon: TONE.pink,
    handle: "rgba(181,119,137,.28)",
  });
  assert.deepEqual(cardTone({ main: "var(--ua-ink)", soft: "var(--ua-soft)" }), {
    title: "var(--ua-ink)",
    icon: "var(--ua-ink)",
    handle: "var(--ua-soft)",
  });
});

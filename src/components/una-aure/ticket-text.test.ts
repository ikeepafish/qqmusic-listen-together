import assert from "node:assert/strict";
import test from "node:test";
import type { ShareTicket } from "../../lib/una-aure/types.ts";
import { sealedLine, ticketLines } from "./ticket-text.ts";

test("ticketLines keeps up to 6 lines intact and folds longer selections to first 3 + fold + last 3", () => {
  assert.deepEqual(ticketLines([1, 2, 3, 4, 5, 6]), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(ticketLines([1, 2, 3, 4, 5, 6, 7]), [1, 2, 3, "fold", 5, 6, 7]);
  assert.deepEqual(ticketLines([]), []);
});

const NOW = Date.UTC(2026, 11, 5, 4, 0);
const base: ShareTicket = {
  id: 1,
  messageId: null,
  song: { mid: "001A", id: 1, title: "a", artist: "b", album: "", seconds: 1 },
  pos: 0,
  lyrics: [],
  sender: "her",
  signer: "",
  createdAt: NOW,
  deliverAt: Date.UTC(2026, 11, 23, 16, 0),
  status: "pending",
  note: "",
};

test("sealedLine formats scheduled time and note preview or lyric count", () => {
  assert.equal(sealedLine(base, NOW), "12.24 00:00");
  assert.equal(sealedLine({ ...base, signer: "tester", note: "节日快乐" }, NOW), "12.24 00:00 · 节日快乐");
  assert.equal(sealedLine({ ...base, lyrics: [{ text: "a" }, { text: "b" }] }, NOW), "12.24 00:00 · 两句歌词");
  assert.equal(sealedLine({ ...base, deliverAt: Date.UTC(2027, 0, 1, 4, 0) }, NOW), "2027.01.01 12:00");
});

test("sealedLine uses createdAt for sent tickets and prefixes AI shares with configured aiName", () => {
  const sent: ShareTicket = { ...base };
  delete sent.status;
  assert.equal(sealedLine({ ...sent, createdAt: Date.UTC(2026, 11, 5, 7, 27), note: "给你听" }, NOW), "12.05 15:27 · 给你听");
  assert.equal(
    sealedLine(
      { ...sent, sender: "him", createdAt: Date.UTC(2026, 11, 5, 7, 27), note: "夜里听" },
      NOW,
      { userName: "我", aiName: "Companion" },
    ),
    "Companion分享 · 12.05 15:27 · 夜里听",
  );
});

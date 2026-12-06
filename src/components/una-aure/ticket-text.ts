import { formatTicketStamp, nowMs } from "../../lib/time.ts";
import type { DisplayNames, ShareTicket } from "../../lib/una-aure/types.ts";

/** Show all lines up to 6; when > 6, show first 3 + "fold" + last 3. */
export function ticketLines<T>(lines: readonly T[]): (T | "fold")[] {
  return lines.length <= 6 ? [...lines] : [...lines.slice(0, 3), "fold", ...lines.slice(-3)];
}

const CN = ["零", "一", "两", "三", "四", "五", "六", "七", "八", "九", "十"];

export function sealedLine(t: ShareTicket, now = nowMs(), names?: DisplayNames): string {
  const parts: string[] = [];
  if (t.sender === "him") {
    parts.push(`${names?.aiName || "AI"}分享`);
  }
  const at = t.status ? t.deliverAt : t.createdAt;
  if (at) parts.push(formatTicketStamp(at, now));
  if (t.status === "failed") parts.push("没寄出");
  const note = (t.note ?? "").trim();
  if (note) parts.push(note.length > 16 ? `${note.slice(0, 16)}…` : note);
  else if (t.lyrics.length > 0) parts.push(`${t.lyrics.length <= 10 ? CN[t.lyrics.length] : t.lyrics.length}句歌词`);
  return parts.filter(Boolean).join(" · ");
}

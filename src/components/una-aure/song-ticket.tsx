import { TONE, tint } from "../ui/palette.ts";
import { formatTicketStamp, nowMs } from "../../lib/time.ts";
import type { ShareTicket } from "../../lib/una-aure/types.ts";
import { ClampText } from "./clamp-text.tsx";
import { openUnaSong } from "./engine.ts";
import { TICKET, UA_NUMS } from "./look.ts";
import { ticketLines } from "./ticket-text.ts";

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function fmtDate(ms: number): string {
  return formatTicketStamp(ms || nowMs());
}

export const TICKET_COVER = 180;

export function SongTicket({
  ticket,
  interactive = true,
  stamp,
  coverHeight = TICKET_COVER,
  onPick,
}: {
  ticket: ShareTicket;
  interactive?: boolean;
  stamp?: number;
  coverHeight?: number;
  onPick?: () => void;
}) {
  const coverUrl = ticket.song.album ? `/api/una-aure?op=cover&id=${encodeURIComponent(ticket.song.album)}` : "";
  const hasLyrics = ticket.lyrics && ticket.lyrics.length > 0;
  const note = (ticket.note ?? "").trim();
  const [day, time = ""] = fmtDate(stamp ?? ticket.createdAt).split(" ");
  const notch = coverHeight + 71;
  const maskVal = `radial-gradient(circle at 0 ${notch}px,transparent 8px,#000 8.5px) left/51% 100% no-repeat,radial-gradient(circle at 100% ${notch}px,transparent 8px,#000 8.5px) right/51% 100% no-repeat`;

  const content = (
    <div
      style={{
        width: 256,
        textAlign: "left",
        color: TICKET.ink,
        fontFamily: "var(--font-song)",
        filter: TICKET.shadow,
      }}
    >
      <div
        style={{
          position: "relative",
          background: TONE.petal,
          overflow: "hidden",
          WebkitMask: maskVal,
          mask: maskVal,
        }}
      >
        <div
          style={{
            position: "relative",
            height: coverHeight,
            background: TONE.peachMilk,
            overflow: "hidden",
          }}
        >
          {coverUrl && (
            <img
              src={coverUrl}
              alt=""
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          )}
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              height: 80,
              background: `linear-gradient(180deg, ${tint("petal", 0)}, ${tint("petal", 0.85)} 70%, ${TONE.petal})`,
            }}
          />
        </div>

        <div
          style={{
            padding: "0 18px",
            marginTop: -4,
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontFamily: "var(--font-song)",
                fontSize: 19,
                fontWeight: 600,
                lineHeight: 1.3,
                overflow: "hidden",
                textOverflow: "ellipsis",
                display: "-webkit-box",
                WebkitLineClamp: 1,
                WebkitBoxOrient: "vertical",
              }}
            >
              {ticket.song.title}
            </div>
            <div
              style={{
                fontFamily: "var(--font-song)",
                fontSize: 13,
                lineHeight: 1.5,
                marginTop: 6,
                color: TICKET.soft,
                overflow: "hidden",
                textOverflow: "ellipsis",
                display: "-webkit-box",
                WebkitLineClamp: 1,
                WebkitBoxOrient: "vertical",
              }}
            >
              {ticket.song.artist}
            </div>
          </div>
          {hasLyrics && (
            <div style={{ flex: "none", fontSize: 18, lineHeight: 1.5, color: TICKET.ink }}>{fmtSec(ticket.pos)}</div>
          )}
        </div>

        <div style={{ margin: "24px 18px 0", borderTop: `1px dashed ${TICKET.dash}` }} />

        {hasLyrics && (
          <>
            <div style={{ padding: "14px 20px 0", display: "flex", flexDirection: "column", gap: 9 }}>
              {ticketLines(ticket.lyrics).map((line, idx) =>
                line === "fold" ? (
                  <div key="fold" aria-hidden="true" style={{ fontSize: 14, lineHeight: 1, color: TICKET.soft }}>
                    ⋯
                  </div>
                ) : (
                  <div key={idx}>
                    <div style={{ fontSize: 14, lineHeight: 1.5 }}>{line.text}</div>
                    {line.trans && (
                      <div style={{ fontFamily: "var(--font-song)", fontSize: 12.5, lineHeight: 1.6, color: TICKET.soft }}>
                        {line.trans}
                      </div>
                    )}
                  </div>
                ),
              )}
            </div>
            <div style={{ margin: "14px 18px 0", borderTop: `1px dashed ${TICKET.dash}` }} />
          </>
        )}

        {note && (
          <ClampText
            text={note}
            lineHeight={22}
            style={{ padding: "12px 18px 0", fontFamily: "var(--font-wenkai)", fontSize: 13, color: TICKET.ink }}
            keyStyle={{ fontFamily: "var(--font-song)", fontSize: 12, color: TICKET.soft }}
          />
        )}

        <div
          style={{
            padding: `${note ? 14 : 12}px 18px 16px`,
            fontFamily: "var(--font-latin)",
            fontSize: 12,
            color: TICKET.faint,
            ...UA_NUMS,
          }}
        >
          {day}
          {time && <span style={{ marginLeft: 10 }}>{time}</span>}
        </div>
      </div>

      <div
        aria-hidden="true"
        style={{
          height: 7,
          background: `linear-gradient(135deg,${TONE.petal} 33%,transparent 33.5%) 0 0/10px 7px repeat-x,linear-gradient(225deg,${TONE.petal} 33%,transparent 33.5%) 0 0/10px 7px repeat-x`,
        }}
      />
    </div>
  );

  if (!interactive) return content;
  return (
    <button
      type="button"
      onClick={() => {
        onPick?.();
        openUnaSong(ticket.song);
      }}
      style={{
        display: "block",
        border: 0,
        padding: 0,
        background: "none",
        cursor: "pointer",
      }}
      aria-label={`播放 ${ticket.song.title}`}
    >
      {content}
    </button>
  );
}

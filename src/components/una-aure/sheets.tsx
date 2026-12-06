import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { DELETE_INK } from "../ui/colors.ts";
import { FULL_TOP_GAP } from "../ui/sheet-snap.ts";
import { readSafeTop, Sheet, SHEET_HANDLE_H } from "../ui/sheet.tsx";
import { useDragReorder } from "../ui/use-drag-reorder.ts";
import { tallestInner } from "../ui/use-keyboard.ts";
import { DROP_CLASS } from "../ui/water.ts";
import { getJson, postJson } from "../../lib/client/api.ts";
import { formatTicketStamp, nowMs, zonedParts, zonedToMs } from "../../lib/time.ts";
import type { DisplayNames, Entry, Line, NoteEntry, ShareTicket, Song } from "../../lib/una-aure/types.ts";
import { ClampText } from "./clamp-text.tsx";
import { patchHome, toast } from "./engine.ts";
import { Mid } from "./mid-text.tsx";
import {
  UA,
  UA_DIM,
  UA_DROP,
  UA_GLASS,
  UA_HEART,
  UA_NOTE_INK,
  UA_NUMS,
  UA_ROW_KEY,
  UA_SHEET_GROUND,
  UA_SHEET_TONE,
} from "./look.ts";
import { SongTicket, TICKET_COVER } from "./song-ticket.tsx";
import { sealedLine } from "./ticket-text.ts";
import {
  AlbumIcon,
  ClockIcon,
  DeleteActionIcon,
  EditActionIcon,
  HeartIcon,
  NextUpIcon,
  QueueAddIcon,
  SendArrowIcon,
  ShareIcon,
  SingerIcon,
  type Frame,
} from "./una-icons.tsx";
import { CoverImg } from "./views-library.tsx";

const FONT = "var(--font-song)";
const NOTE_FONT = "var(--font-wenkai)";
const UA_SHEET = { tone: UA_SHEET_TONE, ground: UA_SHEET_GROUND, font: FONT } as const;

function Bars({ playing }: { playing: boolean }) {
  return (
    <span aria-hidden className={"ua-eq" + (playing ? " is-on" : "")}>
      <span />
      <span />
      <span />
    </span>
  );
}

const QUEUE_ICON = 16;

function RowXIcon() {
  return (
    <svg width={QUEUE_ICON} height={QUEUE_ICON} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" aria-hidden="true">
      <path d="M5 5l14 14M19 5L5 19" />
    </svg>
  );
}

function GripIcon() {
  return (
    <svg width={QUEUE_ICON} height={QUEUE_ICON} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" aria-hidden="true">
      <path d="M5 7.5h14M5 12h14M5 16.5h14" />
    </svg>
  );
}

const QUEUE_ROW = 60;
const ICON_KEY: CSSProperties = { ...UA_ROW_KEY, width: 28, color: UA.tag };

export function QueueSheet({
  queue,
  currentIndex,
  playing,
  flash,
  onClose,
  onJump,
  onReorder,
  onRemove,
  onNextUp,
  onClear,
}: {
  queue: Entry[];
  currentIndex: number;
  playing: boolean;
  flash: { key: string; at: number } | null;
  onClose: () => void;
  onJump: (key: string) => void;
  onReorder: (from: number, to: number) => void;
  onRemove: (key: string) => void;
  onNextUp: (entry: Entry) => void;
  onClear: () => void;
}) {
  const { containerRef, draggingIndex, itemProps, itemStyle } = useDragReorder({
    onCommit: onReorder,
    handle: "[data-drag-handle]",
  });
  const [minHeight] = useState(() => Math.min(8, Math.max(1, queue.length)) * 60);
  const openIndex = useRef(currentIndex);
  const openRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const list = openRef.current;
    if (!list || openIndex.current <= 0) return;
    let scroller: HTMLElement | null = list.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement;
    }
    if (!scroller) return;
    const box = scroller;
    const place = () => {
      const listTop = list.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      box.scrollTop = Math.max(0, listTop + openIndex.current * QUEUE_ROW - QUEUE_ROW / 2);
    };
    place();
    const raf = requestAnimationFrame(place);
    return () => cancelAnimationFrame(raf);
  }, []);

  const clear =
    queue.length > 0 ? (
      <button
        type="button"
        onClick={onClear}
        style={{
          width: 40,
          border: 0,
          background: "none",
          padding: 0,
          textAlign: "right",
          font: `13px/1 ${FONT}`,
          color: UA.soft,
          cursor: "pointer",
          transform: "translateY(2px)",
        }}
      >
        清空
      </button>
    ) : (
      <span aria-hidden />
    );

  return (
    <Sheet latin="Up Next" title="队列" onClose={onClose} action={clear} flush {...UA_SHEET}>
      <div ref={openRef}>
        <div ref={containerRef} style={{ display: "flex", flexDirection: "column", padding: "0 4px", minHeight }}>
          {queue.map((entry, idx) => {
            const active = idx === currentIndex;
            const lifted = draggingIndex === idx;
            return (
              <div
                key={entry.key}
                {...itemProps(idx)}
                onClick={() => onJump(entry.key)}
                style={{
                  ...itemStyle(idx),
                  height: 60,
                  padding: "0 2px 0 10px",
                  borderRadius: 14,
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  cursor: "pointer",
                  WebkitUserSelect: "none",
                  userSelect: "none",
                  WebkitTouchCallout: "none",
                  ...(lifted ? { ...UA_GLASS, boxShadow: "var(--ua-glass-shadow), var(--ua-lift-shadow)" } : null),
                }}
              >
                {flash?.key === entry.key && nowMs() - flash.at < 1500 && (
                  <span
                    key={flash.at}
                    aria-hidden
                    className="ua-flash"
                    style={{ position: "absolute", inset: 0, borderRadius: 14, pointerEvents: "none" }}
                  />
                )}
                <div style={{ width: 44, height: 44, flex: "none", borderRadius: 4, background: UA.coverPh, overflow: "hidden" }}>
                  <CoverImg src={entry.song.album ? `/api/una-aure?op=cover&size=s&id=${encodeURIComponent(entry.song.album)}` : ""} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {active && <Bars playing={playing} />}
                    <span
                      style={{
                        ...ONE_LINE,
                        flex: 1,
                        minWidth: 0,
                        fontSize: 15,
                        lineHeight: 1.3,
                        fontWeight: active ? 600 : 400,
                        color: UA.ink,
                      }}
                    >
                      {entry.song.title}
                    </span>
                  </div>
                  <div style={{ ...ONE_LINE, fontSize: 12, lineHeight: 1.5, color: UA.soft }}>{entry.song.artist}</div>
                </div>
                <button
                  type="button"
                  aria-label={`移出队列 ${entry.song.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(entry.key);
                  }}
                  style={ICON_KEY}
                >
                  <RowXIcon />
                </button>
                {active ? (
                  <span aria-hidden style={{ width: 28, flex: "none" }} />
                ) : (
                  <button
                    type="button"
                    aria-label={`下一首播放 ${entry.song.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onNextUp(entry);
                    }}
                    style={ICON_KEY}
                  >
                    <NextUpIcon size={QUEUE_ICON} color={UA.tag} />
                  </button>
                )}
                <span
                  aria-hidden
                  data-drag-handle=""
                  onClick={(e) => e.stopPropagation()}
                  style={{ ...ICON_KEY, cursor: "grab", touchAction: "none" }}
                >
                  <GripIcon />
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </Sheet>
  );
}

/* ───────── Share Sheet ───────── */

const pad2 = (n: number) => String(n).padStart(2, "0");

function wallOf(ms: number): string {
  const p = zonedParts(ms);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}`;
}

function msOfWall(wall: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(wall);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  return zonedToMs(y, mo, d, h, mi);
}

export type ShareTarget = {
  song: Song;
  pos: number;
  lyrics: { text: string; trans?: string }[];
  sealed?: ShareTicket;
};

const SHARE_ZOOM = 0.8;
const COVER_MIN = 64;
const PICK_AHEAD_MS = 5 * 60_000;
const DUE_SOON_MS = 65_000;

export function ShareSheet({
  target,
  names,
  onClose,
  onDone,
}: {
  target: ShareTarget;
  names: DisplayNames;
  onClose: () => void;
  onDone: (kind: "sent" | "scheduled" | "edited" | "gone") => void;
}) {
  const { song, pos, lyrics, sealed } = target;
  const [text, setText] = useState(sealed?.note ?? "");
  const [when, setWhen] = useState(sealed?.deliverAt ? wallOf(sealed.deliverAt) : "");
  const [ahead, setAhead] = useState(() => wallOf(nowMs() + PICK_AHEAD_MS));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [now] = useState(() => nowMs());
  const [cover, setCover] = useState(TICKET_COVER);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const whenMs = when ? msOfWall(when) : null;

  useLayoutEffect(() => {
    const root = rootRef.current;
    const card = root?.closest<HTMLElement>(".ua-card");
    const inner = root?.closest<HTMLElement>("[data-sheet-inner]");
    if (!root || !card || !inner) return;
    const fit = () => {
      const active = document.activeElement;
      if (active instanceof HTMLTextAreaElement) return;
      const head = card.querySelector<HTMLElement>("[data-sheet-head]")?.offsetHeight ?? 0;
      const room = Math.max(window.innerHeight, tallestInner()) - readSafeTop() - FULL_TOP_GAP;
      const over = SHEET_HANDLE_H + head + inner.offsetHeight - room;
      setCover((c) => {
        const next =
          over > 0
            ? Math.max(COVER_MIN, Math.floor(c - over / SHARE_ZOOM))
            : Math.min(TICKET_COVER, Math.floor(c - over / SHARE_ZOOM));
        return Math.abs(next - c) >= 1 ? next : c;
      });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(inner);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, []);

  const previewTicket: ShareTicket = {
    id: 0,
    messageId: null,
    song,
    pos,
    lyrics,
    sender: "her",
    signer: "",
    createdAt: now,
    ...(text.trim() ? { note: text.trim() } : {}),
  };
  const noteRef = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = noteRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  async function handleSend() {
    if (sending) return;
    setError("");
    const due = whenMs !== null && whenMs < nowMs() + DUE_SOON_MS;
    const deliverWall = when && due ? (sealed ? wallOf(nowMs() + 2 * 60_000) : "") : when;
    setSending(true);
    try {
      if (sealed) {
        const r = await postJson("/api/una-aure", {
          action: "sealed-edit",
          id: sealed.id,
          deliverAt: deliverWall,
          note: text.trim(),
        });
        if (r.status === 409) {
          toast("这张已经寄出了");
          onDone("gone");
          onClose();
          return;
        }
        if (!r.ok) throw Error(r.error?.message || "没存上");
        onDone("edited");
        onClose();
        return;
      }
      const r1 = await postJson<{ shareId?: number; scheduled?: boolean }>("/api/una-aure", {
        action: "share",
        mid: song.mid,
        song,
        pos,
        lyrics,
        note: text.trim(),
        ...(deliverWall ? { deliverAt: deliverWall } : {}),
      });
      const j1 = r1.data;
      if (!r1.ok || !j1?.shareId) throw Error(r1.error?.message || "没分享成");
      patchHome((h) => ({ ...h, sealed: h.sealed + 1 }));
      onDone(j1.scheduled ? "scheduled" : "sent");
      onClose();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "发送失败");
      setSending(false);
    }
  }

  return (
    <Sheet latin="Share" title={`分享给${names.aiName}`} onClose={onClose} flush fitContent {...UA_SHEET}>
      <div ref={rootRef} style={{ padding: "6px 0 0", display: "flex", flexDirection: "column", alignItems: "center" }}>
        <div style={{ zoom: SHARE_ZOOM }}>
          <SongTicket ticket={previewTicket} interactive={false} stamp={whenMs ?? now} coverHeight={cover} />
        </div>
        <div
          style={{
            width: "100%",
            boxSizing: "border-box",
            marginTop: 14,
            minHeight: 50,
            borderRadius: 25,
            ...UA_GLASS,
            padding: "8px 8px 8px 14px",
            display: "flex",
            alignItems: "flex-end",
          }}
        >
          <label
            style={{
              position: "relative",
              flex: "none",
              height: 34,
              display: "flex",
              alignItems: "center",
              gap: 6,
              paddingRight: 12,
              cursor: "pointer",
            }}
          >
            <ClockIcon size={16} color={when ? UA.ink : UA.soft} />
            <span style={{ font: `13px/1 ${FONT}`, color: when ? UA.ink : UA.soft, whiteSpace: "pre", ...UA_NUMS }}>
              {whenMs !== null ? formatTicketStamp(whenMs) : "现在"}
            </span>
            <input
              type="datetime-local"
              aria-label="寄出时间"
              value={when || ahead}
              min={wallOf(now + 60_000)}
              onPointerDown={() => {
                if (!when) setAhead(wallOf(nowMs() + PICK_AHEAD_MS));
              }}
              onChange={(e) => {
                if (e.target.value) setWhen(e.target.value);
              }}
              style={{
                position: "absolute",
                inset: 0,
                opacity: 0,
                width: "100%",
                height: "100%",
                border: 0,
                padding: 0,
                fontSize: 16,
              }}
            />
          </label>
          <span aria-hidden style={{ flex: "none", width: 1, height: 18, marginBottom: 8, background: UA.track }} />
          <textarea
            ref={noteRef}
            rows={1}
            value={text}
            aria-label="附言"
            onChange={(e) => setText(e.target.value)}
            style={{
              flex: 1,
              minWidth: 0,
              border: 0,
              outline: "none",
              resize: "none",
              background: "transparent",
              margin: 0,
              padding: "5px 10px 5px 12px",
              display: "block",
              overflowY: "auto",
              maxHeight: 180,
              fontFamily: NOTE_FONT,
              fontSize: 16,
              zoom: 0.9375,
              lineHeight: "25.6px",
              color: UA.ink,
              caretColor: UA.ink,
            }}
          />
          <button
            type="button"
            aria-label={sealed ? "保存" : `发给${names.aiName}`}
            disabled={sending}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void handleSend()}
            className={DROP_CLASS}
            style={{
              ...UA_DROP,
              width: 34,
              height: 34,
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: sending ? "default" : "pointer",
              opacity: sending ? 0.55 : 1,
              flex: "none",
            }}
          >
            <SendArrowIcon size={16} color={UA.ink} />
          </button>
        </div>
        {error && <div style={{ marginTop: 8, fontSize: 12, color: DELETE_INK }}>{error}</div>}
      </div>
    </Sheet>
  );
}

/* ───────── Notes Sheet ───────── */

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function lineAt(lines: readonly Line[], stamp: number): Line | null {
  let hit: Line | null = null;
  for (const line of lines) {
    if (line.at <= stamp + 0.2) hit = line;
    else break;
  }
  return hit ?? lines[0] ?? null;
}

export function NotesSheet({
  notes,
  lines,
  names,
  onClose,
  onPick,
}: {
  notes: NoteEntry[];
  lines: readonly Line[];
  names: DisplayNames;
  onClose: () => void;
  onPick: (stamp: number) => void;
}) {
  const rows = [...notes].sort((a, b) => a.stamp - b.stamp || a.createdAt - b.createdAt);
  const count = (
    <span style={{ width: 40, textAlign: "right", font: "13px/1 var(--font-latin)", color: UA.soft, ...UA_NUMS, transform: "translateY(1.4px)" }}>
      {notes.length}
    </span>
  );
  const transOf = (at: number) => lines.find((l) => Math.abs(l.at - at) < 0.05)?.trans;
  return (
    <Sheet latin="Notes" title="留言" onClose={onClose} action={count} flush {...UA_SHEET}>
      <div style={{ display: "flex", flexDirection: "column", padding: "0 4px", ...UA_NUMS }}>
        {rows.map((n) => {
          const picked =
            n.lines && n.lines.length > 0
              ? n.lines.map((l) => ({ at: l.at, text: l.text, trans: transOf(l.at) }))
              : [lineAt(lines, n.stamp)]
                  .filter((l): l is Line => Boolean(l))
                  .map((l) => ({ at: l.at, text: l.text, trans: l.trans }));
          const color = n.author === "她" ? UA_NOTE_INK.her : UA_NOTE_INK.him;
          return (
            <button
              key={n.id}
              type="button"
              onTouchStart={() => undefined}
              onClick={() => {
                onClose();
                onPick(n.stamp);
              }}
              className="ua-note-row"
              style={{
                width: "100%",
                border: 0,
                background: "none",
                padding: "12px 10px",
                display: "flex",
                flexDirection: "column",
                textAlign: "left",
                color: UA.ink,
                opacity: n.id < 0 ? 0.6 : 1,
                cursor: "pointer",
                WebkitTapHighlightColor: "transparent",
              }}
            >
              {picked.map((l, k) => (
                <span key={k} style={{ display: "flex", alignItems: "flex-start" }}>
                  <span style={{ flex: "none", width: 48, font: "12.5px/19px var(--font-latin)", color: UA.soft }}>
                    {fmtTime(l.at)}
                  </span>
                  <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                    <span style={{ font: "12.5px/19px var(--font-song)", color: UA.soft }}>{l.text}</span>
                    {l.trans && <span style={{ font: "12.5px/19px var(--font-song)", color: UA.soft }}>{l.trans}</span>}
                  </span>
                </span>
              ))}
              <span
                style={{
                  margin: `${picked.length > 0 ? 6 : 0}px 0 0 48px`,
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 8,
                  alignSelf: "stretch",
                }}
              >
                <span style={{ flex: "none", font: `15px/1.5 ${NOTE_FONT}`, color }}>
                  {n.author === "她" ? names.userName : names.aiName}
                </span>
                <ClampText
                  text={n.body}
                  lineHeight={22.5}
                  style={{ flex: 1, font: `15px/1.5 ${NOTE_FONT}`, color: UA.ink }}
                  keyStyle={{ fontSize: 13, color: UA.soft }}
                />
              </span>
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

/* ───────── Shares / Sealed List ───────── */

export function SealedList({
  names,
  onEdit,
}: {
  names: DisplayNames;
  onEdit: (t: ShareTicket) => void;
}) {
  const [items, setItems] = useState<ShareTicket[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [viewing, setViewing] = useState<ShareTicket | null>(null);
  const [asking, setAsking] = useState<ShareTicket | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);

  const load = useMemo(
    () => async () => {
      const r = await getJson<ShareTicket[]>("/api/una-aure?op=sealed");
      if (!alive.current) return;
      if (!r.ok || !Array.isArray(r.data)) {
        setFailed(true);
        return;
      }
      const list = r.data;
      setItems(list);
      setFailed(false);
      patchHome((h) => ({ ...h, sealed: list.length }));
    },
    [],
  );

  useEffect(() => {
    alive.current = true;
    const t = window.setTimeout(() => void load(), 0);
    return () => {
      window.clearTimeout(t);
      alive.current = false;
    };
  }, [load]);

  useEffect(() => {
    const again = () => void load();
    window.addEventListener(SEALED_CHANGED, again);
    return () => window.removeEventListener(SEALED_CHANGED, again);
  }, [load]);

  async function remove(t: ShareTicket) {
    setBusy(true);
    const before = items;
    setItems((list) => (list ? list.filter((x) => x.id !== t.id) : list));
    patchHome((h) => ({ ...h, sealed: Math.max(0, h.sealed - 1) }));
    const r = await postJson("/api/una-aure", { action: "sealed-delete", id: t.id });
    setBusy(false);
    setAsking(null);
    if (r.ok) return;
    if (r.status === 409) {
      toast("这张已经寄出了");
      void load();
      return;
    }
    setItems(before);
    patchHome((h) => ({ ...h, sealed: h.sealed + 1 }));
    toast("没删掉，再试一次");
  }

  const now = nowMs();
  return (
    <>
      {items === null && !failed && (
        <div style={{ padding: "24px 0", textAlign: "center", fontSize: 13, color: UA.soft }}>…</div>
      )}
      {failed && items === null && (
        <div style={{ padding: "28px 0 0", textAlign: "center", font: "11px/1.4 var(--font-wenkai)", color: UA.soft }}>
          没取到，退出去再进来试试
        </div>
      )}
      {items !== null && items.length === 0 && (
        <div style={{ padding: "28px 0 0", textAlign: "center", font: "11px/1.4 var(--font-wenkai)", color: UA.soft }}>
          还没有分享过歌卡
        </div>
      )}
      {(items ?? []).map((t) => (
        <div key={t.id} style={{ padding: "8px 0", display: "flex", alignItems: "center", gap: 4 }}>
          <button
            type="button"
            onClick={() => setViewing(t)}
            style={{
              flex: 1,
              minWidth: 0,
              border: 0,
              background: "none",
              padding: 0,
              display: "flex",
              alignItems: "center",
              gap: 13,
              textAlign: "left",
              color: UA.ink,
              cursor: "pointer",
            }}
          >
            <div style={{ width: 50, height: 50, borderRadius: 4, flex: "none", background: UA.coverPh, overflow: "hidden" }}>
              <CoverImg src={t.song.album ? `/api/una-aure?op=cover&size=s&id=${encodeURIComponent(t.song.album)}` : ""} />
            </div>
            <div style={{ flex: 1, minWidth: 0, height: 50, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
              <div style={{ ...ONE_LINE, fontSize: 15, lineHeight: "17px", marginTop: -1 }}>{t.song.title}</div>
              <div style={{ ...ONE_LINE, fontSize: 12, lineHeight: "14px", color: UA.soft }}>{t.song.artist}</div>
              <div style={{ ...ONE_LINE, fontSize: 11, lineHeight: "13px", marginBottom: -1, letterSpacing: ".04em", color: UA.tag }}>
                {sealedLine(t, now, names)}
              </div>
            </div>
          </button>
          {t.sender === "her" && t.status && (
            <div style={{ flex: "none", display: "flex", gap: 2, marginRight: -6 }}>
              <button type="button" aria-label="编辑" onClick={() => onEdit(t)} style={SMALL_KEY}>
                <EditActionIcon size={15} color={UA.soft} />
              </button>
              <button type="button" aria-label="删除" onClick={() => setAsking(t)} style={SMALL_KEY}>
                <DeleteActionIcon size={15} color={DELETE_INK} />
              </button>
            </div>
          )}
        </div>
      ))}

      {viewing && (
        <div
          role="dialog"
          aria-label={viewing.song.title}
          onClick={() => setViewing(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 70,
            background: UA_DIM,
            backdropFilter: "blur(14px)",
            WebkitBackdropFilter: "blur(14px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflowY: "auto",
            padding: "calc(24px + env(safe-area-inset-top)) 0 calc(24px + env(safe-area-inset-bottom))",
            animation: "ua-fade-in .3s ease both",
          }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ zoom: 1.12, margin: "auto" }}>
            <SongTicket
              ticket={viewing}
              interactive={!viewing.status}
              stamp={viewing.status ? viewing.deliverAt : viewing.createdAt}
              onPick={() => setViewing(null)}
            />
          </div>
        </div>
      )}

      {asking && (
        <CenterConfirm
          title="取消寄出？"
          label="删除"
          busy={busy}
          onConfirm={() => void remove(asking)}
          onCancel={() => setAsking(null)}
        />
      )}
    </>
  );
}

function CenterConfirm({
  title,
  label,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  label: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-label={title}
      onClick={onCancel}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        background: UA_DIM,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        animation: "ua-fade-in .2s ease both",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          ...UA_SHEET_GROUND,
          width: "min(260px, calc(100% - 80px))",
          boxSizing: "border-box",
          padding: "22px 20px 18px",
          borderRadius: 20,
          textAlign: "center",
          boxShadow: "0 18px 40px -16px rgba(0,0,0,.35)",
        }}
      >
        <div style={{ font: `15px/1.45 ${FONT}`, color: UA.ink }}>{title}</div>
        <button
          type="button"
          className={`ua-tap ${DROP_CLASS}`}
          disabled={busy}
          onClick={onConfirm}
          style={{
            ...UA_DROP,
            display: "block",
            width: "100%",
            marginTop: 18,
            padding: "12px 0",
            borderRadius: 14,
            font: `14px/1 ${FONT}`,
            letterSpacing: ".06em",
            color: DELETE_INK,
            cursor: "pointer",
            opacity: busy ? 0.6 : 1,
          }}
        >
          <span style={{ display: "inline-block" }}>{label}</span>
        </button>
      </div>
    </div>
  );
}

export const SEALED_CHANGED = "audimus:sealed-changed";

const SMALL_KEY: CSSProperties = {
  width: 32,
  height: 28,
  border: 0,
  background: "none",
  padding: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
};

const ROW_GO_MS = 170;
const TILE_ICON = 18;
const TILE_FRAME: Record<"next" | "heart" | "queue" | "share", Frame> = {
  next: { box: "5 4 15.5 17.5" },
  heart: { box: "2 2.05 20 19.45" },
  queue: { box: "4 6 17.5 15" },
  share: { box: "3 3 18 18" },
};

export function SongMenuSheet({
  song,
  liked,
  onClose,
  onLike,
  onNextUp,
  onQueue,
  onShare,
  onArtist,
  onAlbum,
}: {
  song: Song;
  liked: boolean;
  onClose: () => void;
  onLike: () => void;
  onNextUp?: () => void;
  onQueue: () => void;
  onShare: () => void;
  onArtist?: () => void;
  onAlbum?: () => void;
}) {
  const coverUrl = song.album ? `/api/una-aure?op=cover&id=${encodeURIComponent(song.album)}` : "";
  const tiles: { key: string; icon: ReactNode; label: string; run: () => void }[] = [
    ...(onNextUp
      ? [
          {
            key: "next-up",
            icon: <NextUpIcon size={TILE_ICON} color={UA.ink} frame={TILE_FRAME.next} />,
            label: "下一首播放",
            run: () => {
              onNextUp();
              onClose();
            },
          },
        ]
      : []),
    {
      key: "like",
      icon: <HeartIcon size={TILE_ICON} color={liked ? UA_HEART : UA.ink} fill={liked} frame={TILE_FRAME.heart} />,
      label: liked ? "取消收藏" : "收藏",
      run: () => {
        onLike();
        onClose();
      },
    },
    {
      key: "queue",
      icon: <QueueAddIcon size={TILE_ICON} color={UA.ink} frame={TILE_FRAME.queue} />,
      label: "加入队列",
      run: () => {
        onQueue();
        onClose();
      },
    },
    {
      key: "share",
      icon: <ShareIcon size={TILE_ICON} color={UA.ink} frame={TILE_FRAME.share} />,
      label: "分享歌卡",
      run: () => {
        onClose();
        onShare();
      },
    },
  ];

  const lines: { key: string; icon: ReactNode; text: string; run: () => void }[] = [
    ...(onAlbum && song.album
      ? [
          {
            key: "album",
            icon: <AlbumIcon size={22} color={UA.ink} />,
            text: `专辑：${song.albumName || song.title}`,
            run: () => {
              onClose();
              onAlbum();
            },
          },
        ]
      : []),
    ...(onArtist && song.singerMid
      ? [
          {
            key: "artist",
            icon: <SingerIcon size={22} color={UA.ink} />,
            text: `歌手：${song.artist}`,
            run: () => {
              onClose();
              onArtist();
            },
          },
        ]
      : []),
  ];

  return (
    <Sheet latin="Options" title={song.title} label={`${song.title} 的选项`} onClose={onClose} bare {...UA_SHEET}>
      <div style={{ padding: "10px 10px 0", display: "flex", flexDirection: "column", color: UA.ink }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ width: 58, height: 58, flex: "none", borderRadius: 6, overflow: "hidden", background: UA.coverPh }}>
            {coverUrl && (
              <img src={coverUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ ...ONE_LINE, font: `18px/1.35 ${FONT}`, color: UA.ink }}>{song.title}</div>
            <div style={{ ...ONE_LINE, marginTop: 2, font: `13px/1.45 ${FONT}`, color: UA.soft }}>{song.artist}</div>
          </div>
        </div>

        <div style={{ marginTop: 20, display: "grid", gridTemplateColumns: `repeat(${tiles.length}, minmax(0,1fr))`, gap: 8 }}>
          {tiles.map((tile) => (
            <button
              key={tile.key}
              type="button"
              onTouchStart={() => undefined}
              onClick={() => setTimeout(tile.run, ROW_GO_MS)}
              style={{
                border: 0,
                background: "none",
                padding: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 7,
                cursor: "pointer",
                WebkitTapHighlightColor: "transparent",
              }}
            >
              <span
                data-cp="big"
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: 18,
                  background: "var(--ua-tile)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {tile.icon}
              </span>
              <span style={{ font: `12px/1.3 ${FONT}`, color: UA.ink, whiteSpace: "normal" }}>{tile.label}</span>
            </button>
          ))}
        </div>

        {lines.length > 0 && (
          <div style={{ marginTop: 14, display: "flex", flexDirection: "column" }}>
            {lines.map((line) => (
              <button
                key={line.key}
                type="button"
                onClick={() => setTimeout(line.run, ROW_GO_MS)}
                style={{
                  height: 50,
                  border: 0,
                  background: "none",
                  padding: "0 4px",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  textAlign: "left",
                  cursor: "pointer",
                  WebkitTapHighlightColor: "transparent",
                }}
              >
                <span style={{ flex: "none", display: "flex" }}>{line.icon}</span>
                <span style={{ flex: 1, minWidth: 0, ...ONE_LINE, font: `15px/50px ${FONT}`, color: UA.ink }}>
                  {line.text}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}

const ONE_LINE = {
  overflow: "hidden",
  display: "-webkit-box",
  WebkitLineClamp: 1,
  WebkitBoxOrient: "vertical",
  wordBreak: "break-all",
} as const;

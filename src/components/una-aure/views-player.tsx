import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { DROP_CLASS } from "../ui/water.ts";
import { tick } from "../../lib/client/haptic.ts";
import { formatNoteDay } from "../../lib/time.ts";
import { noteTimes } from "../../lib/una-aure/note-lines.ts";
import type {
  DisplayNames,
  EarSegment,
  EarStatus,
  Entry,
  Line,
  NoteEntry,
  NoteLine,
  PlayMode,
} from "../../lib/una-aure/types.ts";
import { ClampText } from "./clamp-text.tsx";
import { UA, UA_DROP, UA_GLASS, UA_HEART, UA_KNOB, UA_NOTE_INK, UA_NUMS as NUMS } from "./look.ts";
import { lyricLines } from "./lyric-lines.ts";
import { Mid } from "./mid-text.tsx";
import { useAudioDur, usePos } from "./pos-store.ts";
import { Ink, KEY_INK_RIGHT, rightSecondKey, RowKeys, SECOND_ICON } from "./top-keys.tsx";
import {
  CheckIcon,
  CloseXIcon,
  HeadphonesIcon,
  HeartIcon,
  ModeIcon,
  NextIcon,
  NoteBubblesIcon,
  NoteMarkIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  QueueIcon,
  ShareIcon,
} from "./una-icons.tsx";

const ROUND = (size: number) =>
  ({
    width: size,
    height: size,
    flex: "none",
    borderRadius: "50%",
    padding: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
  }) as const;

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function earLine(ear: { status: EarStatus; segments: EarSegment[]; summary: string } | null, pos: number): string {
  if (!ear || ear.status !== "done") return "";
  const hit = ear.segments.find((s) => pos >= s.start && pos <= s.end);
  if (hit?.text) return hit.text;
  const prev = [...ear.segments].reverse().find((s) => s.start <= pos);
  return prev?.text || ear.summary || "";
}

function useScrub(dur: number, onSeek: (sec: number) => void) {
  const [drag, setDrag] = useState<number | null>(null);
  const ratioAt = (e: ReactPointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
  };
  return {
    drag,
    handlers: {
      onPointerDown(e: ReactPointerEvent<HTMLElement>) {
        if (e.button !== 0) return;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Fallback to simple tap
        }
        setDrag(ratioAt(e) * dur);
      },
      onPointerMove(e: ReactPointerEvent<HTMLElement>) {
        if (drag !== null) setDrag(ratioAt(e) * dur);
      },
      onPointerUp(e: ReactPointerEvent<HTMLElement>) {
        if (drag === null) return;
        const sec = ratioAt(e) * dur;
        setDrag(null);
        onSeek(sec);
      },
      onPointerCancel() {
        setDrag(null);
      },
    },
  };
}

export function PlayerView({
  entry,
  names,
  playing,
  mode,
  liked,
  notes,
  shares = 0,
  ear,
  onBack,
  onHome,
  onOpenLyrics,
  onOpenNotes,
  onJumpNote,
  onToggleLike,
  onSeek,
  onPrev,
  onTogglePlay,
  onNext,
  onChangeMode,
  onOpenShare,
  onOpenQueue,
  onOpenArtist,
}: {
  entry: Entry;
  names: DisplayNames;
  playing: boolean;
  mode: PlayMode;
  liked: boolean;
  notes: NoteEntry[];
  shares?: number;
  ear: { status: EarStatus; segments: EarSegment[]; summary: string } | null;
  onBack: () => void;
  onHome?: () => void;
  onOpenLyrics: () => void;
  onOpenNotes: () => void;
  onJumpNote: (stamp: number) => void;
  onToggleLike: () => void;
  onSeek: (sec: number) => void;
  onPrev: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onChangeMode: (m: PlayMode) => void;
  onOpenShare: () => void;
  onOpenQueue: () => void;
  onOpenArtist?: () => void;
}) {
  const [modeMenu, setModeMenu] = useState(false);
  const livePos = usePos();
  const audioDur = useAudioDur();
  const known = entry.song.seconds || audioDur;
  const dur = known || 1;
  const scrub = useScrub(dur, onSeek);
  const pos = scrub.drag ?? livePos;
  const earText = useMemo(() => earLine(ear, pos), [ear, pos]);
  const coverUrl = entry.song.album ? `/api/una-aure?op=cover&id=${encodeURIComponent(entry.song.album)}` : "";
  const chorusPct = entry.song.chorus && entry.song.chorus < dur ? (entry.song.chorus / dur) * 100 : null;
  const pct = known ? Math.min(100, Math.max(0, (pos / dur) * 100)) : 0;
  const rem = Math.max(0, dur - pos);

  const fg = UA.ink;
  const fgMid = UA.soft;
  const fgSoft = UA.soft;
  const fgIcon = UA.ink;
  const trackBg = UA.track;

  const noteDots = useMemo(() => {
    const seen = new Set<number>();
    const out: { pct: number; stamp: number }[] = [];
    for (const n of notes) {
      const p = Math.round(Math.min(100, Math.max(0, (n.stamp / dur) * 100)));
      if (!seen.has(p)) {
        seen.add(p);
        out.push({ pct: p, stamp: n.stamp });
      }
    }
    return out;
  }, [notes, dur]);

  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        color: fg,
        fontFamily: "var(--font-song)",
      }}
      onClick={() => modeMenu && setModeMenu(false)}
    >
      <div style={{ position: "relative", height: "100%", display: "flex", flexDirection: "column" }}>
        <RowKeys onBack={onBack} {...(onHome ? { onHome } : {})} />

        <button
          type="button"
          aria-label="看歌词"
          onClick={onOpenLyrics}
          style={{
            flex: "none",
            alignSelf: "center",
            width: "min(calc(100% - 52px), 42vh)",
            aspectRatio: "1",
            marginTop: 8,
            border: 0,
            padding: 0,
            borderRadius: 12,
            overflow: "hidden",
            background: UA.coverPh,
            boxShadow: "0 18px 40px -20px rgba(0,0,0,.4)",
            cursor: "pointer",
          }}
        >
          {coverUrl && (
            <img src={coverUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          )}
        </button>

        <div
          style={{
            flex: 1,
            minHeight: 0,
            padding: "26px 26px calc(10px + env(safe-area-inset-bottom))",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div style={{ textAlign: "center" }}>
            <div style={{ display: "grid", gridTemplateColumns: "44px minmax(0,1fr) 44px", alignItems: "center", gap: 6, minHeight: 44 }}>
              <span style={{ justifySelf: "start", fontSize: 11, lineHeight: 1, color: fgMid }}>
                {entry.by === "他" ? `${names.aiName}点的` : ""}
              </span>
              <span
                style={{
                  fontSize: 24,
                  fontWeight: 600,
                  lineHeight: 1.25,
                  overflow: "hidden",
                  display: "-webkit-box",
                  WebkitLineClamp: 1,
                  WebkitBoxOrient: "vertical",
                  wordBreak: "break-all",
                }}
              >
                <Mid>{entry.song.title}</Mid>
              </span>
              <button
                type="button"
                aria-label="红心"
                onClick={onToggleLike}
                style={{
                  justifySelf: "end",
                  width: 44,
                  height: 44,
                  marginRight: -11,
                  border: 0,
                  background: "none",
                  padding: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <HeartIcon size={22} color={liked ? UA_HEART : fg} fill={liked} />
              </button>
            </div>
            <button
              type="button"
              disabled={!onOpenArtist || !entry.song.singerMid}
              onClick={onOpenArtist}
              style={{
                marginTop: 10,
                border: 0,
                background: "none",
                padding: 0,
                fontFamily: "var(--font-song)",
                fontSize: 15,
                lineHeight: 1.4,
                color: fgMid,
                cursor: onOpenArtist && entry.song.singerMid ? "pointer" : "default",
              }}
            >
              <Mid>{entry.song.artist}</Mid>
            </button>
          </div>

          <div style={{ marginTop: 21 }}>
            <div
              role="slider"
              aria-label="进度"
              aria-valuemin={0}
              aria-valuemax={dur}
              aria-valuenow={Math.floor(pos)}
              tabIndex={0}
              {...scrub.handlers}
              style={{ padding: "10px 0 8px", cursor: "pointer", touchAction: "none" }}
            >
              <div style={{ position: "relative", height: 2, borderRadius: 2, background: trackBg }}>
                <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${pct}%`, borderRadius: 2, background: fg }} />
                <div
                  style={{
                    position: "absolute",
                    left: `calc(${pct}% - 5px)`,
                    top: -4,
                    width: 10,
                    height: 10,
                    borderRadius: "50%",
                    background: fg,
                  }}
                />
                {noteDots.map((dot) => (
                  <button
                    key={dot.pct}
                    type="button"
                    aria-label={`看 ${fmtTime(dot.stamp)} 的留言`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onPointerUp={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onJumpNote(dot.stamp);
                    }}
                    style={{
                      position: "absolute",
                      left: `calc(${dot.pct}% - 12px)`,
                      top: -11,
                      width: 24,
                      height: 24,
                      border: 0,
                      padding: 0,
                      background: "none",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                      zIndex: 1,
                      WebkitTapHighlightColor: "transparent",
                    }}
                  >
                    <span aria-hidden style={{ width: 4, height: 4, borderRadius: "50%", background: UA.soft }} />
                  </button>
                ))}
                {chorusPct !== null && (
                  <div
                    aria-hidden="true"
                    style={{
                      position: "absolute",
                      left: `calc(${chorusPct}% - 2.5px)`,
                      top: -1.5,
                      width: 5,
                      height: 5,
                      borderRadius: "50%",
                      background: fg,
                    }}
                  />
                )}
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 12, color: fgSoft }}>
              <span style={{ flex: "none" }}><Mid>{fmtTime(pos)}</Mid></span>
              {earText ? (
                <span
                  style={{
                    minWidth: 0,
                    display: "flex",
                    alignItems: "center",
                    gap: 5,
                    fontSize: 11,
                    color: fgIcon,
                    overflow: "hidden",
                  }}
                >
                  <span style={{ flex: "none", display: "flex", transform: "translateY(0.4px)" }}>
                    <HeadphonesIcon size={13} color={fgIcon} />
                  </span>
                  <span
                    style={{
                      minWidth: 0,
                      overflow: "hidden",
                      display: "-webkit-box",
                      WebkitLineClamp: 1,
                      WebkitBoxOrient: "vertical",
                      wordBreak: "break-all",
                    }}
                  >
                    <Mid>{`${names.aiName}听到：${earText}`}</Mid>
                  </span>
                </span>
              ) : (
                <span />
              )}
              <span style={{ flex: "none" }}><Mid>{known ? `−${fmtTime(rem)}` : "--:--"}</Mid></span>
            </div>
          </div>

          <div style={{ marginTop: 30, display: "flex", alignItems: "center", justifyContent: "center", gap: 36 }}>
            <button type="button" aria-label="上一首" onClick={onPrev} className={DROP_CLASS} style={{ ...UA_DROP, ...ROUND(52) }}>
              <PrevIcon size={26} color={fg} />
            </button>
            <button
              type="button"
              aria-label={playing ? "暂停" : "播放"}
              onClick={onTogglePlay}
              className={DROP_CLASS}
              style={{ ...UA_KNOB, border: 0, ...ROUND(68) }}
            >
              {playing ? <PauseIcon size={32} color={fg} /> : <PlayIcon size={32} color={fg} />}
            </button>
            <button type="button" aria-label="下一首" onClick={onNext} className={DROP_CLASS} style={{ ...UA_DROP, ...ROUND(52) }}>
              <NextIcon size={26} color={fg} />
            </button>
          </div>

          <div style={{ position: "relative", marginTop: "auto", display: "flex", justifyContent: "space-between", padding: "16px 4px 0" }}>
            <div style={{ position: "relative" }}>
              <button
                type="button"
                aria-label="播放模式"
                onClick={(e) => {
                  e.stopPropagation();
                  setModeMenu((v) => !v);
                }}
                style={{
                  width: 48,
                  height: 48,
                  border: 0,
                  background: "none",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <ModeIcon mode={mode} size={24} color={fgIcon} />
              </button>
              {modeMenu && (
                <div className="ua-mode-pop" onClick={(e) => e.stopPropagation()}>
                  {(
                    [
                      ["shuffle", "随机"],
                      ["order", "顺序"],
                      ["single", "单曲"],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        onChangeMode(m);
                        setModeMenu(false);
                      }}
                      style={{
                        height: 36,
                        padding: "0 12px",
                        borderRadius: 10,
                        border: 0,
                        background: mode === m ? "rgba(var(--ua-ink-rgb),.08)" : "transparent",
                        color: UA.ink,
                        fontSize: 13.5,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        cursor: "pointer",
                      }}
                    >
                      <ModeIcon mode={m} size={16} color={mode === m ? UA.ink : UA.soft} />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              aria-label="留言"
              onClick={onOpenNotes}
              style={{
                position: "relative",
                width: 48,
                height: 48,
                border: 0,
                background: "none",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
            >
              <NoteBubblesIcon size={24} color={fgIcon} />
              {notes.length > 0 && (
                <span style={{ position: "absolute", right: 6, top: 8, fontFamily: "var(--font-latin)", fontSize: 10, color: fgIcon }}>
                  {notes.length}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-label={`分享给${names.aiName}听`}
              onClick={onOpenShare}
              style={{
                position: "relative",
                width: 48,
                height: 48,
                border: 0,
                background: "none",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
            >
              <ShareIcon size={22} color={fgIcon} />
              {shares > 0 && (
                <span style={{ position: "absolute", right: 6, top: 8, fontFamily: "var(--font-latin)", fontSize: 10, color: fgIcon }}>
                  {shares}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-label="队列"
              onClick={onOpenQueue}
              style={{
                width: 48,
                height: 48,
                border: 0,
                background: "none",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
            >
              <QueueIcon size={24} color={fgIcon} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const FOLLOW_PAUSE_MS = 3000;
const LINE_BOX = { now: { size: 21, lh: 29, dy: 2.5 }, rest: { size: 16, lh: 23, dy: 2 } } as const;
const CIRCLE_INSET = 3.6;
const MARK_PAD = 1;

function CheckCircle({ on, lh, dy, onToggle }: { on: boolean; lh: number; dy: number; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-label="勾选这句"
      aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation();
        tick();
        onToggle();
      }}
      style={{
        flex: "none",
        width: 36,
        height: lh + 12,
        margin: "-6px 0 -6px -16px",
        border: 0,
        background: "none",
        padding: `0 ${CIRCLE_INSET}px 0 0`,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        justifyContent: "flex-end",
        transform: `translateY(${dy}px)`,
        cursor: "pointer",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <span
        aria-hidden
        style={{
          width: 14,
          height: 14,
          borderRadius: "50%",
          boxSizing: "border-box",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          ...(on ? { background: UA.ink } : { border: "1.25px solid rgba(var(--ua-ink-rgb),.55)" }),
        }}
      >
        {on && (
          <svg
            width={9}
            height={9}
            viewBox="0 0 24 24"
            fill="none"
            stroke={UA.onInk}
            strokeWidth={3.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        )}
      </span>
    </button>
  );
}

const NOTE_FONT = "var(--font-wenkai)";

function NoteRow({ note, names, now }: { note: NoteEntry; names: DisplayNames; now: number }) {
  const color = note.author === "她" ? UA_NOTE_INK.her : UA_NOTE_INK.him;
  const times = note.lines && note.lines.length > 0 ? noteTimes(note.lines) : fmtTime(note.stamp);
  return (
    <div
      style={{
        margin: "2px 40px 12px 0",
        paddingLeft: 12,
        borderLeft: `1px solid ${color}`,
        display: "flex",
        alignItems: "flex-start",
        fontSize: 12.5,
        lineHeight: "20px",
        color: UA.ink,
        opacity: note.id < 0 ? 0.6 : 1,
      }}
    >
      <span style={{ flex: "none", fontFamily: NOTE_FONT, color }}>
        {note.author === "她" ? names.userName : names.aiName}
      </span>
      <span style={{ flex: "none", ...NUMS, fontSize: 11, color: UA.soft, margin: "0 12px 0 10px" }}>
        {note.createdAt > 0 ? formatNoteDay(note.createdAt, now) : ""}
      </span>
      <ClampText text={note.body} lineHeight={20} style={{ flex: 1, fontFamily: NOTE_FONT }} keyStyle={{ fontSize: 12, color: UA.soft }} />
      <span style={{ flex: "none", ...NUMS, fontSize: 11, color: UA.tag, marginLeft: 16 }}>{times}</span>
    </div>
  );
}

function noteIndexes(note: NoteEntry, lyrics: readonly Line[]): number[] {
  const byTime = (at: number) => {
    let idx = 0;
    for (let i = 0; i < lyrics.length; i++) {
      if (lyrics[i]!.at <= at + 0.2) idx = i;
      else break;
    }
    return idx;
  };
  if (!note.lines || note.lines.length === 0) return [byTime(note.stamp)];
  const out = new Set<number>();
  for (const l of note.lines) {
    const same = lyrics[l.i];
    out.add(same && Math.abs(same.at - l.at) < 0.05 ? l.i : byTime(l.at));
  }
  return [...out].sort((a, b) => a - b);
}

export function LyricsView({
  entry,
  names,
  playing,
  notes,
  picking,
  focusAt,
  onBack,
  onHome,
  onSeek,
  onTogglePlay,
  onAddNote,
  onOpenNotes,
}: {
  entry: Entry;
  names: DisplayNames;
  playing: boolean;
  notes: NoteEntry[];
  picking: boolean;
  focusAt?: number;
  onBack: () => void;
  onHome?: () => void;
  onSeek: (sec: number) => void;
  onTogglePlay: () => void;
  onAddNote: (lines: NoteLine[], pos: number, text: string) => Promise<boolean>;
  onOpenNotes: () => void;
}) {
  const livePos = usePos();
  const [now] = useState(() => Date.now());
  const coverUrl = entry.song.album ? `/api/una-aure?op=cover&id=${encodeURIComponent(entry.song.album)}` : "";
  const audioDur = useAudioDur();
  const known = entry.song.seconds || audioDur;
  const dur = known || 1;
  const scrub = useScrub(dur, onSeek);
  const pos = scrub.drag ?? livePos;
  const pct = known ? Math.min(100, Math.max(0, (pos / dur) * 100)) : 0;
  const lyrics = useMemo(
    () => lyricLines(entry.lyrics, entry.song.title, entry.song.artist),
    [entry.lyrics, entry.song.title, entry.song.artist],
  );
  const ink = UA.ink;

  const activeIdx = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (lyrics[i]!.at <= livePos + 0.2) idx = i;
      else break;
    }
    return Math.max(0, idx);
  }, [lyrics, livePos]);

  const [checked, setChecked] = useState<number[]>([]);
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const rows = useRef<(HTMLDivElement | null)[]>([]);
  const handScrollUntil = useRef(0);
  const sortedChecked = useMemo(() => [...checked].sort((a, b) => a - b), [checked]);
  const composeAt = sortedChecked.at(-1) ?? null;

  const center = (idx: number, smooth: boolean) => {
    const list = listRef.current;
    const line = rows.current[idx];
    if (!list || !line) return;
    const top = Math.max(0, line.offsetTop - list.clientHeight * 0.4 + line.offsetHeight / 2);
    if (smooth) list.scrollTo({ top, behavior: "smooth" });
    else list.scrollTop = top;
  };

  useEffect(() => {
    if (checked.length > 0 || Date.now() < handScrollUntil.current) return;
    center(activeIdx, true);
  }, [activeIdx, checked.length]);

  useEffect(() => {
    if (focusAt !== undefined && lyrics.length > 0) {
      let at = 0;
      for (let i = 0; i < lyrics.length; i++) {
        if (lyrics[i]!.at <= focusAt + 0.2) at = i;
        else break;
      }
      handScrollUntil.current = Date.now() + FOLLOW_PAUSE_MS;
      center(at, false);
      return;
    }
    center(activeIdx, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { marks, under } = useMemo(() => {
    const marks = new Map<number, "她" | "他">();
    const under = new Map<number, NoteEntry[]>();
    const ordered = [...notes].sort((a, b) => a.createdAt - b.createdAt);
    for (const n of ordered) {
      const idxs = noteIndexes(n, lyrics);
      for (const i of idxs) marks.set(i, n.author);
      const last = idxs.at(-1)!;
      under.set(last, [...(under.get(last) ?? []), n]);
    }
    return { marks, under };
  }, [notes, lyrics]);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft, composeAt]);

  function toggle(i: number) {
    setChecked((list) => (list.includes(i) ? list.filter((x) => x !== i) : [...list, i]));
  }

  function submitNote() {
    const text = draft.trim();
    const picked = sortedChecked.map((i) => ({ i, at: lyrics[i]!.at, text: lyrics[i]!.text })).filter((l) => l.text);
    if (!text || picked.length === 0) return;
    const keep = checked;
    setDraft("");
    setChecked([]);
    inputRef.current?.blur();
    void onAddNote(picked, pos, text).then((ok) => {
      if (!ok) {
        setDraft(text);
        setChecked(keep);
      }
    });
  }

  const composeTimes = sortedChecked.length > 0 ? noteTimes(sortedChecked.map((i) => ({ i, at: lyrics[i]!.at }))) : "";

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden", color: ink, fontFamily: "var(--font-song)" }}>
      <div style={{ position: "relative", height: "100%", display: "flex", flexDirection: "column" }}>
        <RowKeys
          onBack={onBack}
          {...(onHome ? { onHome } : {})}
          right={
            <button
              type="button"
              aria-label="过往留言"
              onClick={onOpenNotes}
              className="ua-top-btn"
              style={{ position: "relative", ...rightSecondKey(SECOND_ICON.size, SECOND_ICON.notes) }}
            >
              <Ink k="notes">
                <NoteBubblesIcon size={SECOND_ICON.size} color={ink} />
              </Ink>
              {notes.length > 0 && (
                <span
                  style={{
                    position: "absolute",
                    right: 5,
                    top: 7,
                    ...NUMS,
                    fontFamily: "var(--font-latin)",
                    fontSize: 10,
                    color: ink,
                  }}
                >
                  {notes.length}
                </span>
              )}
            </button>
          }
        />

        <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 12, padding: "6px 26px 0", flex: "none" }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 4,
              overflow: "hidden",
              flex: "none",
              background: UA.coverPh,
              boxShadow: "0 4px 10px rgba(0,0,0,.12)",
            }}
          >
            {coverUrl && (
              <img src={coverUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 500, lineHeight: 1.3 }}><Mid>{entry.song.title}</Mid></div>
            <div style={{ fontSize: 14, color: ink }}><Mid>{entry.song.artist}</Mid></div>
          </div>
        </div>

        <div
          ref={listRef}
          onTouchStart={() => {
            handScrollUntil.current = Date.now() + FOLLOW_PAUSE_MS;
          }}
          onTouchMove={() => {
            handScrollUntil.current = Date.now() + FOLLOW_PAUSE_MS;
          }}
          onWheel={() => {
            handScrollUntil.current = Date.now() + FOLLOW_PAUSE_MS;
          }}
          style={{
            position: "relative",
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            padding: `18px ${KEY_INK_RIGHT - CIRCLE_INSET}px 40vh 26px`,
            display: "flex",
            flexDirection: "column",
          }}
        >
          {lyrics.map((line, i) => {
            const dist = Math.abs(i - activeIdx);
            const isCurrent = i === activeIdx;
            const on = checked.includes(i);
            const box = isCurrent ? LINE_BOX.now : LINE_BOX.rest;
            const mark = marks.get(i);
            const above = i < activeIdx;
            const base = isCurrent ? 1 : dist === 1 ? (above ? 0.55 : 0.6) : dist === 2 ? (above ? 0.42 : 0.45) : dist === 3 ? 0.3 : 0.16;
            const opacity = on ? Math.max(base, 0.85) : base;

            return (
              <div key={`${line.at}-${i}`}>
                <div
                  ref={(el) => {
                    rows.current[i] = el;
                  }}
                  style={{ display: "flex", alignItems: "flex-start", padding: "6px 0", opacity, transition: "opacity .2s ease" }}
                >
                  <button
                    type="button"
                    aria-label="跳到这句"
                    className="ua-lyric-line"
                    onClick={() => onSeek(line.at)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      marginRight: 14,
                      border: 0,
                      background: "none",
                      padding: 0,
                      textAlign: "left",
                      font: "inherit",
                      color: ink,
                      cursor: "pointer",
                    }}
                  >
                    <div style={{ fontSize: box.size, lineHeight: `${box.lh}px`, fontWeight: isCurrent ? 600 : 400 }}>
                      <Mid>{line.text}</Mid>
                    </div>
                    {line.trans && (
                      <div
                        style={{
                          fontSize: isCurrent ? 15 : 13,
                          lineHeight: 1.45,
                          marginTop: isCurrent ? 3 : 2,
                          fontWeight: isCurrent ? 600 : 400,
                        }}
                      >
                        <Mid>{line.trans}</Mid>
                      </div>
                    )}
                  </button>
                  {mark && (
                    <span
                      style={{
                        flex: "none",
                        height: box.lh,
                        display: "flex",
                        alignItems: "center",
                        transform: `translateY(${box.dy}px)`,
                        marginRight: picking ? 10 - 2.4 - MARK_PAD : CIRCLE_INSET - MARK_PAD,
                      }}
                    >
                      <NoteMarkIcon size={12} color={mark === "她" ? UA_NOTE_INK.her : UA_NOTE_INK.him} />
                    </span>
                  )}
                  {picking && <CheckCircle on={on} lh={box.lh} dy={box.dy} onToggle={() => toggle(i)} />}
                </div>

                {(under.get(i) ?? []).map((n) => (
                  <NoteRow key={n.id} note={n} names={names} now={now} />
                ))}

                {composeAt === i && (
                  <div
                    style={{
                      ...UA_GLASS,
                      display: "flex",
                      alignItems: "flex-end",
                      minHeight: 36,
                      margin: "2px 36px 12px -4px",
                      padding: "3px 4px 3px 12px",
                      boxSizing: "border-box",
                      borderRadius: 18,
                      fontSize: 12.5,
                      color: ink,
                    }}
                  >
                    <span style={{ flex: "none", fontFamily: NOTE_FONT, color: UA_NOTE_INK.her, lineHeight: "30px" }}>
                      {names.userName}
                    </span>
                    <span style={{ flex: "none", ...NUMS, fontSize: 11, color: UA.soft, margin: "0 12px 0 10px", lineHeight: "30px" }}>
                      {composeTimes}
                    </span>
                    <textarea
                      ref={inputRef}
                      data-una-note=""
                      rows={1}
                      value={draft}
                      placeholder="写一句"
                      onChange={(e) => setDraft(e.target.value)}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        border: 0,
                        outline: "none",
                        resize: "none",
                        background: "transparent",
                        padding: "5px 0",
                        margin: 0,
                        fontFamily: NOTE_FONT,
                        fontSize: 16,
                        zoom: 0.78,
                        lineHeight: "25.6px",
                        color: ink,
                        caretColor: ink,
                        overflowY: "auto",
                        maxHeight: 180,
                        display: "block",
                      }}
                    />
                    <button
                      type="button"
                      aria-label="清空"
                      disabled={!draft}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setDraft("");
                        inputRef.current?.focus();
                      }}
                      style={{
                        width: 30,
                        height: 30,
                        flex: "none",
                        border: 0,
                        background: "none",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                        opacity: draft ? 1 : 0.4,
                      }}
                    >
                      <CloseXIcon size={15} color={ink} />
                    </button>
                    <button
                      type="button"
                      aria-label="留下"
                      disabled={!draft.trim()}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={submitNote}
                      style={{
                        width: 30,
                        height: 30,
                        flex: "none",
                        border: 0,
                        background: "none",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                        opacity: draft.trim() ? 1 : 0.4,
                      }}
                    >
                      <CheckIcon size={15} color={ink} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div
          style={{
            position: "relative",
            padding: "10px 26px calc(24px + env(safe-area-inset-bottom))",
            display: "flex",
            alignItems: "center",
            gap: 16,
            flex: "none",
          }}
        >
          <div
            role="slider"
            aria-label="进度"
            aria-valuemin={0}
            aria-valuemax={dur}
            aria-valuenow={Math.floor(pos)}
            tabIndex={0}
            {...scrub.handlers}
            style={{
              flex: 1,
              minWidth: 0,
              position: "relative",
              height: 22,
              display: "flex",
              alignItems: "center",
              cursor: "pointer",
              touchAction: "none",
            }}
          >
            <div style={{ width: "100%", height: 2, borderRadius: 2, background: UA.track }} />
            <div style={{ position: "absolute", left: 0, width: `${pct}%`, height: 2, borderRadius: 2, background: ink }} />
            <div style={{ position: "absolute", left: `calc(${pct}% - 4px)`, width: 8, height: 8, borderRadius: "50%", background: ink }} />
            <div
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: 22,
                display: "flex",
                justifyContent: "space-between",
                ...NUMS,
                fontSize: 11,
                color: ink,
              }}
            >
              <span><Mid>{fmtTime(pos)}</Mid></span>
              <span><Mid>{known ? fmtTime(known) : "--:--"}</Mid></span>
            </div>
          </div>

          <button
            type="button"
            aria-label={playing ? "暂停" : "播放"}
            onClick={onTogglePlay}
            style={{
              width: 44,
              height: 44,
              marginRight: -6,
              border: 0,
              background: "none",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <span className={DROP_CLASS} style={{ ...UA_KNOB, ...ROUND(34) }}>
              {playing ? <PauseIcon size={18} color={ink} /> : <PlayIcon size={18} color={ink} />}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { TONE } from "./palette.ts";
import {
  cardDetents,
  fingerSpeed,
  FULL_TOP_GAP,
  releaseSheet,
  SHEET_INSET,
  sheetHalf,
  stick,
  unstick,
} from "./sheet-snap.ts";
import { cardTone, type SheetTone } from "./sheet-tone.ts";
import { tallestInner, useKeyboardFrame, useRevealFocused } from "./use-keyboard.ts";

export const COVER_BACKDROP = {
  position: "fixed",
  top: 0,
  left: 0,
  right: 0,
  height: "var(--ua-cover, 100lvh)",
} as const;

export const SHEET_INK = TONE.body;
export const SHEET_FAINT = TONE.faint;
export const SHEET_ACCENT = TONE.pink;

export type SheetPage = { key: string; node: ReactNode; onBack: () => void };

const SHEET_TITLE_FONT = '400 22px/1.3 "Parisienne", var(--font-latin)';
const TITLE_NO_FAKE = { fontSynthesis: "none" } as const;

const HANDLE_H = 18;
export const SHEET_HANDLE_H = HANDLE_H;
const CARD_EASE = "cubic-bezier(.22,1,.36,1)";
const CARD_SETTLE = `height .34s ${CARD_EASE}`;
const ROUND_AMP = "1.8";

type Gesture = {
  startY: number;
  startHeight: number;
  lastY: number;
  recent: { y: number; t: number }[];
};

type CardHead = {
  latin: string;
  title: ReactNode;
  label?: string;
  onConfirm?: () => void;
  action?: ReactNode;
  confirmDisabled: boolean;
  font: string;
  toolbar?: ReactNode;
  bare?: boolean;
  ground?: CSSProperties;
  tone?: SheetTone;
  flush?: boolean;
  fitContent?: boolean;
};

const Embed = createContext<{ back: () => void } | null>(null);

type CardDrag = { begin: (y: number) => void; move: (y: number) => void; end: () => void };
type CardHost = CardDrag & {
  dragging: () => boolean;
  onClose: () => void;
  bottomPad: string;
};

const Host = createContext<CardHost | null>(null);

export function readSafeTop(): number {
  if (typeof document === "undefined") return 0;
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;padding-top:var(--ua-safe-top,0px)";
  document.body.appendChild(probe);
  const top = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return top;
}

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

function naturalHeight(wrap: HTMLElement): number | null {
  const inner = wrap.querySelector<HTMLElement>("[data-sheet-inner]");
  if (!inner) return null;
  const head = wrap.querySelector<HTMLElement>("[data-sheet-head]")?.offsetHeight ?? 0;
  const tool = wrap.querySelector<HTMLElement>("[data-sheet-tool]")?.offsetHeight ?? 0;
  return Math.ceil(HANDLE_H + head + tool + inner.offsetHeight);
}

export function Sheet({
  latin,
  title,
  label,
  onClose,
  onConfirm,
  action,
  confirmDisabled = false,
  font = "var(--font-system)",
  toolbar,
  children,
  page,
  bare = false,
  ground,
  tone,
  flush,
  fitContent,
}: {
  latin: string;
  title: ReactNode;
  label?: string;
  onClose: () => void;
  onConfirm?: () => void;
  action?: ReactNode;
  confirmDisabled?: boolean;
  font?: string;
  toolbar?: ReactNode;
  children: ReactNode;
  page?: SheetPage | null;
  bare?: boolean;
  ground?: CSSProperties;
  tone?: SheetTone;
  flush?: boolean;
  fitContent?: boolean;
}) {
  const embed = useContext(Embed);
  const head: CardHead = {
    latin,
    title,
    label,
    onConfirm,
    action,
    confirmDisabled,
    font,
    toolbar,
    bare,
    ground,
    ...(tone ? { tone } : {}),
    ...(flush ? { flush } : {}),
    ...(fitContent ? { fitContent } : {}),
  };
  if (embed) {
    return (
      <CardPage head={head} back={embed.back}>
        {children}
      </CardPage>
    );
  }
  return (
    <GlassCard head={head} page={page ?? null} onClose={onClose}>
      {children}
    </GlassCard>
  );
}

function GlassCard({
  head,
  page,
  onClose,
  children,
}: {
  head: CardHead;
  page: SheetPage | null;
  onClose: () => void;
  children: ReactNode;
}) {
  const keyboard = useKeyboardFrame();
  const card = useRef<HTMLDivElement>(null);
  useRevealFocused(card, keyboard);
  const rootWrap = useRef<HTMLDivElement>(null);
  const pageWrap = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState(() =>
    typeof window === "undefined"
      ? { vh: 844, safeTop: 0 }
      : { vh: window.innerHeight, safeTop: readSafeTop() },
  );
  const [natural, setNatural] = useState<number | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const pageKey = page?.key ?? null;
  const [shownKey, setShownKey] = useState(pageKey);
  if (shownKey !== pageKey) {
    setShownKey(pageKey);
    setChosen(null);
  }
  const [settled, setSettled] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef(0);

  const vh = keyboard
    ? keyboard.height
    : Math.max(screen.vh, isStandaloneMode() ? tallestInner() : 0);
  const topInset = keyboard ? Math.max(0, screen.safeTop - keyboard.top) : screen.safeTop;
  const flush = Boolean(head.flush) && !keyboard;
  const max = Math.round(vh - topInset - FULL_TOP_GAP - (flush ? 0 : SHEET_INSET));
  const fit = natural ?? sheetHalf(vh);
  const detents =
    keyboard || head.fitContent ? [Math.min(fit, max)] : cardDetents(fit, sheetHalf(vh), max);
  const free = detents.length > 1;
  const resting =
    chosen !== null && (free ? chosen <= max : detents.includes(chosen)) ? chosen : detents[0]!;
  const height = Math.min(max, resting);

  useEffect(() => {
    const onResize = () => setScreen({ vh: window.innerHeight, safeTop: readSafeTop() });
    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
    };
  }, []);

  const remeasure = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const wrap = pageKey !== null ? pageWrap.current : rootWrap.current;
    if (!wrap) return;
    gesture.current = null;
    const measure = () => {
      if (gesture.current) return;
      const next = naturalHeight(wrap);
      if (next !== null) setNatural(next);
    };
    remeasure.current = measure;
    measure();
    const observer = new ResizeObserver(measure);
    for (const selector of ["[data-sheet-inner]", "[data-sheet-head]", "[data-sheet-tool]"]) {
      const element = wrap.querySelector(selector);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [pageKey]);

  useEffect(() => {
    if (natural === null || settled) return;
    const id = requestAnimationFrame(() => setSettled(true));
    return () => cancelAnimationFrame(id);
  }, [natural, settled]);

  const drag = useRef<CardDrag>({ begin: () => {}, move: () => {}, end: () => {} });
  useLayoutEffect(() => {
    drag.current = {
      begin(y) {
        gesture.current = {
          startY: y,
          startHeight: unstick(height, detents),
          lastY: y,
          recent: [{ y, t: performance.now() }],
        };
        const element = card.current;
        if (element) element.style.transition = "none";
      },
      move(y) {
        const g = gesture.current;
        if (!g) return;
        const now = performance.now();
        g.lastY = y;
        g.recent.push({ y, t: now });
        while (g.recent.length > 2 && now - g.recent[1]!.t > 100) g.recent.shift();
        if (frame.current) return;
        frame.current = requestAnimationFrame(() => {
          frame.current = 0;
          const live = gesture.current;
          if (!live || !card.current) return;
          card.current.style.height = `${Math.max(0, Math.min(max, stick(live.startHeight - (live.lastY - live.startY), detents)))}px`;
        });
      },
      end() {
        const g = gesture.current;
        gesture.current = null;
        if (!g) return;
        cancelAnimationFrame(frame.current);
        frame.current = 0;
        const released = Math.max(
          0,
          Math.min(max, stick(g.startHeight - (g.lastY - g.startY), detents)),
        );
        const next = releaseSheet({
          height: released,
          start: stick(g.startHeight, detents),
          velocity: fingerSpeed(g.recent, performance.now()),
          max,
          detents,
          travel: g.startY - g.lastY,
          snap: !free,
        });
        if (next === "close") {
          onClose();
          return;
        }
        const element = card.current;
        if (element) {
          element.style.transition = CARD_SETTLE;
          element.style.height = `${Math.min(max, next)}px`;
        }
        setChosen(next);
        remeasure.current();
      },
    };
  });

  const host: CardHost = {
    begin: (y) => drag.current.begin(y),
    move: (y) => drag.current.move(y),
    end: () => drag.current.end(),
    dragging: () => gesture.current !== null,
    onClose,
    bottomPad: keyboard
      ? "10px"
      : flush
        ? "calc(var(--ua-safe-bottom, 0px) + 12px)"
        : "calc(max(var(--ua-safe-bottom, 0px) - 10px, 0px) + 12px)",
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={head.label ?? (typeof head.title === "string" ? head.title : head.latin)}
      style={{
        position: "fixed",
        left: 0,
        right: 0,
        ...(keyboard ? { top: keyboard.top, height: keyboard.height } : { top: 0, bottom: 0 }),
        zIndex: 60,
        fontFamily: head.font,
      }}
    >
      <div
        onClick={onClose}
        style={{
          ...COVER_BACKDROP,
          background: "rgba(140,112,122,.12)",
          animation: "ua-fade-in .42s ease both",
        }}
      />
      <div
        ref={card}
        className="ua-card"
        style={{
          position: "absolute",
          left: `calc(env(safe-area-inset-left, 0px) + ${SHEET_INSET}px)`,
          right: `calc(env(safe-area-inset-right, 0px) + ${SHEET_INSET}px)`,
          bottom: flush ? 0 : SHEET_INSET,
          height,
          borderRadius: flush ? "28px 28px 0 0" : 28,
          transition: settled ? CARD_SETTLE : "none",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          animation: `ua-sheet-rise .42s ${CARD_EASE} both`,
          transformOrigin: "50% 100%",
          ...(head.ground ?? {
            background: "rgba(255,255,255,.58)",
            backdropFilter: "blur(24px) saturate(140%)",
            WebkitBackdropFilter: "blur(24px) saturate(140%)",
            boxShadow:
              "inset 0 0 0 1px rgba(255,255,255,.72), 0 -10px 40px -14px rgba(60,50,60,.26)",
          }),
        }}
      >
        <Host.Provider value={host}>
          <DragZone
            style={{
              flex: "none",
              height: HANDLE_H,
              display: "flex",
              justifyContent: "center",
              paddingTop: 8,
              boxSizing: "border-box",
              cursor: "grab",
            }}
          >
            <div
              aria-hidden
              style={{ width: 36, height: 5, borderRadius: 3, background: cardTone(head.tone).handle }}
            />
          </DragZone>
          <div style={{ position: "relative", flex: 1, minHeight: 0, overflow: "hidden" }}>
            <div
              ref={rootWrap}
              className="ua-card-root"
              aria-hidden={page ? true : undefined}
              inert={page ? true : undefined}
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                transform: page ? "translateX(-100%)" : "none",
                visibility: page ? "hidden" : "visible",
                transition: page
                  ? `transform .34s ${CARD_EASE}, visibility 0s linear .34s`
                  : `transform .34s ${CARD_EASE}`,
              }}
            >
              <CardPage head={head} back={null}>
                {children}
              </CardPage>
            </div>
            {page && (
              <div
                key={page.key}
                ref={pageWrap}
                className="ua-card-page"
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  flexDirection: "column",
                  animation: `ua-card-page-in .34s ${CARD_EASE} both`,
                }}
              >
                <Embed.Provider value={{ back: page.onBack }}>{page.node}</Embed.Provider>
              </div>
            )}
          </div>
        </Host.Provider>
      </div>
    </div>
  );
}

function DragZone({
  style,
  head = false,
  children,
}: {
  style: CSSProperties;
  head?: boolean;
  children: ReactNode;
}) {
  const host = useContext(Host)!;
  return (
    <div
      data-sheet-head={head ? "" : undefined}
      onPointerDown={(event) => {
        if (event.button !== 0 || (event.target as Element).closest("button, input, textarea")) {
          return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        host.begin(event.clientY);
      }}
      onPointerMove={(event) => {
        if (host.dragging()) host.move(event.clientY);
      }}
      onPointerUp={() => host.end()}
      onPointerCancel={() => host.end()}
      onLostPointerCapture={() => host.end()}
      style={{ ...style, touchAction: "none" }}
    >
      {children}
    </div>
  );
}

function CardPage({
  head,
  back,
  children,
}: {
  head: CardHead;
  back: (() => void) | null;
  children: ReactNode;
}) {
  const host = useContext(Host)!;
  return (
    <>
      {!head.bare && (
        <DragZone
          head
          style={{
            flex: "none",
            display: "grid",
            gridTemplateColumns: "40px minmax(0,1fr) 40px",
            alignItems: "center",
            gap: 8,
            padding: "4px 16px 12px",
          }}
        >
          <CardKey
            label={back ? "返回" : "关掉"}
            kind={back ? "back" : "close"}
            onPress={back ?? host.onClose}
            {...(head.tone ? { color: cardTone(head.tone).icon, y: head.tone.keyY } : {})}
          />
          <div
            style={{
              minWidth: 0,
              overflow: "hidden",
              maxHeight: "1.3em",
              textAlign: "center",
              font: SHEET_TITLE_FONT,
              ...TITLE_NO_FAKE,
              color: cardTone(head.tone).title,
            }}
          >
            {head.latin}
          </div>
          {head.action ??
            (head.onConfirm ? (
              <CardKey
                label="好了"
                kind="check"
                onPress={head.onConfirm}
                disabled={head.confirmDisabled}
                {...(head.tone ? { color: cardTone(head.tone).icon, y: head.tone.keyY } : {})}
              />
            ) : (
              <span aria-hidden />
            ))}
        </DragZone>
      )}
      {head.toolbar && (
        <div data-sheet-tool="" style={{ flex: "none" }}>
          {head.toolbar}
        </div>
      )}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          overscrollBehavior: "contain",
          WebkitOverflowScrolling: "touch",
        }}
      >
        <Embed.Provider value={null}>
          <div data-sheet-inner="" style={{ padding: `0 8px ${host.bottomPad}` }}>
            {children}
          </div>
        </Embed.Provider>
      </div>
    </>
  );
}

/**
 * Phosphor Icons, Regular weight (MIT, see LICENSE-phosphor next to this file): x, check, caret-left.
 * 256 grid, filled paths.
 */
const KEY_ICON = {
  close: "M205.66,194.34a8,8,0,0,1-11.32,11.32L128,139.31,61.66,205.66a8,8,0,0,1-11.32-11.32L116.69,128,50.34,61.66A8,8,0,0,1,61.66,50.34L128,116.69l66.34-66.35a8,8,0,0,1,11.32,11.32L139.31,128Z",
  check: "M229.66,77.66l-128,128a8,8,0,0,1-11.32,0l-56-56a8,8,0,0,1,11.32-11.32L96,188.69,218.34,66.34a8,8,0,0,1,11.32,11.32Z",
  back: "M165.66,202.34a8,8,0,0,1-11.32,11.32l-80-80a8,8,0,0,1,0-11.32l80-80a8,8,0,0,1,11.32,11.32L91.31,128Z",
} as const;

/** The ✓ and ‹ ink is not centred in its grid; these move it back (measured). */
const KEY_ICON_NUDGE = { close: undefined, check: "translate(-0.3px, -0.56px)", back: "translateX(0.56px)" } as const;

function CardKey({
  label,
  kind,
  onPress,
  disabled = false,
  color = SHEET_ACCENT,
  y,
}: {
  label: string;
  kind: "close" | "back" | "check";
  onPress: () => void;
  disabled?: boolean;
  color?: string;
  y?: number | undefined;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-cp="pudding"
      data-cp-amp={ROUND_AMP}
      onTouchStart={() => {}}
      onClick={onPress}
      disabled={disabled}
      style={{
        width: 40,
        height: 40,
        padding: 0,
        border: 0,
        borderRadius: "50%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.45 : 1,
        WebkitTapHighlightColor: "transparent",
        ...(y ? { position: "relative", top: y } : {}),
        background: "var(--ua-night-key, rgba(255,255,255,.5))",
        boxShadow: "var(--ua-night-edge, inset 0 0 0 1px rgba(255,255,255,.8))",
      }}
    >
      <span style={{ display: "flex", transform: KEY_ICON_NUDGE[kind] }}>
        <svg width={18} height={18} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" style={{ flex: "none", color }}>
          <path d={KEY_ICON[kind]} />
        </svg>
      </span>
    </button>
  );
}

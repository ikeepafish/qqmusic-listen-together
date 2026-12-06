import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { tick } from "../../lib/client/haptic.ts";

const HOLD_MS = 300;
const SLOP = 9;
const EASE = "cubic-bezier(.22,1,.36,1)";
const EDGE = 80;
const MAX_SPEED = 14;

type Drag = { index: number; dy: number; step: number; mids: number[] | null; half: number };

function scrollerOf(node: HTMLElement | null): HTMLElement {
  for (let el = node?.parentElement ?? null; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === "auto" || overflowY === "scroll") && el.scrollHeight > el.clientHeight) {
      return el;
    }
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

function edgesOf(scroller: HTMLElement): { top: number; bottom: number } {
  const page = scroller === document.scrollingElement || scroller === document.documentElement;
  if (!page) {
    const box = scroller.getBoundingClientRect();
    return { top: box.top, bottom: box.bottom };
  }
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;height:var(--ua-nav-inset,0px)";
  document.body.appendChild(probe);
  const inset = probe.offsetHeight;
  probe.remove();
  return { top: 0, bottom: (window.visualViewport?.height ?? window.innerHeight) - inset };
}

export function useDragReorder({
  enabled = true,
  bounds,
  handle,
  onCommit,
}: {
  enabled?: boolean;
  handle?: string;
  bounds?: (index: number) => [number, number];
  onCommit: (from: number, to: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const holdRef = useRef<{
    index: number;
    x: number;
    y: number;
    step: number;
    mids: number[] | null;
    half: number;
    timer: number;
    scroller: HTMLElement;
    scroll0: number;
  } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [justDropped, setJustDropped] = useState(false);
  const lastY = useRef(0);
  const frame = useRef<number | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const swallowClick = useRef(false);

  useEffect(() => {
    dragRef.current = drag;
  }, [drag]);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const block = (event: TouchEvent) => {
      if (dragRef.current) event.preventDefault();
    };
    node.addEventListener("touchmove", block, { passive: false });
    return () => node.removeEventListener("touchmove", block);
  }, []);

  useEffect(
    () => () => {
      if (holdRef.current) window.clearTimeout(holdRef.current.timer);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  useEffect(() => {
    if (!justDropped) return;
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setJustDropped(false)));
    return () => cancelAnimationFrame(id);
  }, [justDropped]);

  function follow() {
    const hold = holdRef.current;
    if (!hold || !dragRef.current) return;
    const next = {
      index: hold.index,
      dy: lastY.current - hold.y + (hold.scroller.scrollTop - hold.scroll0),
      step: hold.step,
      mids: hold.mids,
      half: hold.half,
    };
    dragRef.current = next;
    setDrag(next);
  }

  function autoScroll() {
    frame.current = null;
    const hold = holdRef.current;
    if (!hold || !dragRef.current) return;
    const { top, bottom } = edgesOf(hold.scroller);
    const y = lastY.current;
    let speed = 0;
    if (y < top + EDGE) speed = -MAX_SPEED * Math.min(1, (top + EDGE - y) / EDGE);
    else if (y > bottom - EDGE) speed = MAX_SPEED * Math.min(1, (y - (bottom - EDGE)) / EDGE);
    if (speed !== 0) {
      const before = hold.scroller.scrollTop;
      hold.scroller.scrollTop = before + speed;
      if (hold.scroller.scrollTop !== before) follow();
    }
    frame.current = requestAnimationFrame(autoScroll);
  }

  function target(current: Drag): number {
    const [min, max] = bounds ? bounds(current.index) : [0, Number.MAX_SAFE_INTEGER];
    let to = current.index + Math.round(current.dy / current.step);
    const mids = current.mids;
    if (mids) {
      const mid = mids[current.index]! + current.dy;
      to = current.index;
      for (let j = current.index + 1; j < mids.length && mid + current.half > mids[j]!; j++) to = j;
      if (to === current.index) {
        for (let j = current.index - 1; j >= 0 && mid - current.half < mids[j]!; j--) to = j;
      }
    }
    return Math.min(max, Math.max(min, to));
  }

  function end(commit: boolean) {
    const hold = holdRef.current;
    const current = dragRef.current;
    if (hold) window.clearTimeout(hold.timer);
    holdRef.current = null;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    if (!current) return;
    dragRef.current = null;
    swallowClick.current = true;
    const to = target(current);
    setJustDropped(true);
    setDrag(null);
    if (commit && to !== current.index) onCommit(current.index, to);
  }

  function itemProps(index: number) {
    return {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (!enabled) return;
        swallowClick.current = false;
        if (handle && !(event.target instanceof Element && event.target.closest(handle))) return;
        const gap = containerRef.current
          ? parseFloat(getComputedStyle(containerRef.current).rowGap) || 0
          : 0;
        const boxes = Array.from(containerRef.current?.children ?? [], (child) =>
          child.getBoundingClientRect(),
        );
        const heights = boxes.map((box) => box.height);
        const uneven = boxes.length > 1 && Math.max(...heights) - Math.min(...heights) > 1;
        const pitch = boxes.length > 1 ? boxes[1]!.top - boxes[0]!.top : 0;
        const plain = event.currentTarget.offsetHeight + gap;
        const step = !uneven && pitch - plain > 1 ? pitch : plain;
        const mids = uneven ? boxes.map((box) => box.top + box.height / 2) : null;
        const half = event.currentTarget.offsetHeight / 2;
        const { clientX: x, clientY: y } = event;
        const scroller = scrollerOf(containerRef.current);
        const row = event.currentTarget;
        const pointerId = event.pointerId;
        lastY.current = y;
        const timer = window.setTimeout(() => {
          try {
            row.setPointerCapture(pointerId);
          } catch {
            // Pointer already released
          }
          const next = { index, dy: 0, step, mids, half };
          dragRef.current = next;
          setDrag(next);
          tick();
          if (frame.current === null) frame.current = requestAnimationFrame(autoScroll);
        }, HOLD_MS);
        holdRef.current = {
          index,
          x,
          y,
          step,
          mids,
          half,
          timer,
          scroller,
          scroll0: scroller.scrollTop,
        };
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const hold = holdRef.current;
        if (!hold) return;
        lastY.current = event.clientY;
        if (!dragRef.current) {
          if (Math.abs(event.clientY - hold.y) > SLOP || Math.abs(event.clientX - hold.x) > SLOP) {
            window.clearTimeout(hold.timer);
            holdRef.current = null;
          }
          return;
        }
        follow();
      },
      onPointerUp() {
        end(true);
      },
      onPointerCancel() {
        end(true);
      },
      onClickCapture(event: MouseEvent) {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        event.stopPropagation();
        event.preventDefault();
      },
    };
  }

  function itemStyle(index: number): CSSProperties {
    if (!drag) {
      return { position: "relative", transition: justDropped ? "none" : `transform .22s ${EASE}` };
    }
    if (drag.index === index) {
      return {
        position: "relative",
        zIndex: 2,
        transform: `translateY(${drag.dy}px) scale(1.02)`,
        transition: "none",
        touchAction: "none",
      };
    }
    const to = target(drag);
    let shift = 0;
    if (to > drag.index && index > drag.index && index <= to) shift = -1;
    if (to < drag.index && index < drag.index && index >= to) shift = 1;
    return {
      position: "relative",
      zIndex: 1,
      transform: `translateY(${shift * drag.step}px)`,
      transition: `transform .22s ${EASE}`,
      touchAction: "none",
    };
  }

  return {
    containerRef,
    dragging: drag !== null,
    draggingIndex: drag?.index ?? null,
    itemProps,
    itemStyle,
  };
}

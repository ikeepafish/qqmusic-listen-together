import { useEffect, useRef, useState, type RefObject } from "react";
import { editingNow as editing } from "../../lib/client/editing.ts";

const KEYBOARD_MIN = 120;

export type KeyboardFrame = { top: number; height: number } | null;

let tallest = 0;

export function tallestInner(): number {
  if (typeof window === "undefined") return 844;
  tallest = Math.max(tallest, window.innerHeight);
  return tallest;
}

export function keyboardGap(viewport: VisualViewport): number {
  return tallestInner() - viewport.height;
}

export function useKeyboardFrame({
  pinTop = true,
  settleTop = false,
}: { pinTop?: boolean; settleTop?: boolean } = {}): KeyboardFrame {
  const [frame, setFrame] = useState<KeyboardFrame>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let wasOpen = false;
    let offSince = 0;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;

    const update = () => {
      if (viewport.height < 1 && editing()) (document.activeElement as HTMLElement | null)?.blur();
      const open = keyboardGap(viewport) > KEYBOARD_MIN && viewport.height >= 1 && editing();
      if (pinTop && open && tallestInner() - window.innerHeight > KEYBOARD_MIN && window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
      if (!pinTop && wasOpen && !open && !editing() && window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
      if (settleTop && !open && window.scrollY !== 0) {
        const now = Date.now();
        if (!offSince) offSince = now;
        if (!editing() || now - offSince >= 800) {
          window.scrollTo(0, 0);
          offSince = 0;
        } else if (!settleTimer) {
          settleTimer = setTimeout(() => {
            settleTimer = undefined;
            update();
          }, 820 - (now - offSince));
        }
      } else {
        offSince = 0;
      }
      wasOpen = open;
      setFrame((previous) => {
        if (!open) return previous === null ? previous : null;
        const next = { top: Math.round(viewport.offsetTop), height: Math.round(viewport.height) };
        return previous && previous.top === next.top && previous.height === next.height
          ? previous
          : next;
      });
    };

    const timers: ReturnType<typeof setTimeout>[] = [];
    const remeasure = () => {
      update();
      for (const ms of [100, 300, 700, 1200]) timers.push(setTimeout(update, ms));
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") remeasure();
    };
    const onRotate = () => {
      tallest = 0;
      update();
    };

    update();
    window.addEventListener("orientationchange", onRotate);
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", remeasure);
    window.addEventListener("focus", remeasure);
    window.addEventListener("resize", update);
    if (settleTop) window.addEventListener("scroll", update, { passive: true });
    document.addEventListener("focusin", remeasure);
    document.addEventListener("focusout", remeasure);
    document.addEventListener("selectionchange", update);
    return () => {
      timers.forEach(clearTimeout);
      clearTimeout(settleTimer);
      window.removeEventListener("scroll", update);
      window.removeEventListener("orientationchange", onRotate);
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", remeasure);
      window.removeEventListener("focus", remeasure);
      window.removeEventListener("resize", update);
      document.removeEventListener("focusin", remeasure);
      document.removeEventListener("focusout", remeasure);
      document.removeEventListener("selectionchange", update);
    };
  }, [pinTop, settleTop]);

  return frame;
}

const REVEAL_PAD = 12;

export function useRevealFocused(root: RefObject<HTMLElement | null>, frame: KeyboardFrame) {
  const top = frame?.top;
  const height = frame?.height;
  useEffect(() => {
    if (height === undefined) return;
    const reveal = () => {
      const card = root.current;
      const field = document.activeElement;
      if (!card || !(field instanceof HTMLElement) || !card.contains(field)) return;
      let box = field.parentElement;
      while (box && box !== card) {
        const overflow = getComputedStyle(box).overflowY;
        if ((overflow === "auto" || overflow === "scroll") && box.scrollHeight > box.clientHeight) break;
        box = box.parentElement;
      }
      if (!box || box === card) return;
      const area = box.getBoundingClientRect();
      const at = field.getBoundingClientRect();
      if (at.bottom > area.bottom - REVEAL_PAD) {
        box.scrollTop += Math.min(
          at.bottom - area.bottom + REVEAL_PAD,
          at.top - area.top - REVEAL_PAD,
        );
      } else if (at.top < area.top + REVEAL_PAD) {
        box.scrollTop -= area.top + REVEAL_PAD - at.top;
      }
    };
    const timers: ReturnType<typeof setTimeout>[] = [];
    const soon = () => {
      for (const ms of [0, 120, 360]) timers.push(setTimeout(reveal, ms));
    };
    soon();
    document.addEventListener("focusin", soon);
    return () => {
      timers.forEach(clearTimeout);
      document.removeEventListener("focusin", soon);
    };
  }, [root, top, height]);
}

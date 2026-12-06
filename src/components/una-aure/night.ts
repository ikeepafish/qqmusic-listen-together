import { useSyncExternalStore } from "react";

const KEY = "audimus:night";
let cached: boolean | null = null;
const subs = new Set<() => void>();

function syncDocAttr(night: boolean) {
  if (typeof document !== "undefined") {
    document.documentElement.toggleAttribute("data-ua-night-doc", night);
  }
}

function read(): boolean {
  if (cached !== null) return cached;
  try {
    cached = window.localStorage.getItem(KEY) === "1";
  } catch {
    cached = false;
  }
  syncDocAttr(cached);
  return cached;
}

export function getUaNight(): boolean {
  return typeof window === "undefined" ? false : read();
}

export function setUaNight(next: boolean): void {
  cached = next;
  syncDocAttr(next);
  try {
    window.localStorage.setItem(KEY, next ? "1" : "0");
  } catch {
    // Ignore storage quota / private browsing errors
  }
  for (const fn of subs) fn();
}

const subscribe = (fn: () => void) => {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
};

export function useUaNight(): boolean {
  return useSyncExternalStore(subscribe, getUaNight, () => false);
}

export function _resetUaNightForTest(): void {
  cached = null;
}

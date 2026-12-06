import { useSyncExternalStore } from "react";

let pos = 0;
const subs = new Set<() => void>();

export function setPos(next: number): void {
  if (next === pos) return;
  pos = next;
  for (const fn of subs) fn();
}

export function getPos(): number {
  return pos;
}

const subscribe = (fn: () => void) => {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
};

export function usePos(): number {
  return useSyncExternalStore(subscribe, getPos, () => 0);
}

let dur = 0;
const durSubs = new Set<() => void>();

export function setAudioDur(next: number): void {
  const value = Number.isFinite(next) && next > 0 ? next : 0;
  if (value === dur) return;
  dur = value;
  for (const fn of durSubs) fn();
}

const subscribeDur = (fn: () => void) => {
  durSubs.add(fn);
  return () => {
    durSubs.delete(fn);
  };
};

export function useAudioDur(): number {
  return useSyncExternalStore(subscribeDur, () => dur, () => 0);
}

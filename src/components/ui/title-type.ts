import type { CSSProperties } from "react";

export const TITLE_FONT = `"Alex Brush", var(--font-latin)`;
export const TITLE_SCALE = 1.25;
export const TITLE_TOP = 16;

const SIZE = { main: 44, sub: 32 } as const;
export type TitleLevel = keyof typeof SIZE;

export function titleType(level: TitleLevel): CSSProperties {
  return {
    fontFamily: TITLE_FONT,
    fontStyle: "normal",
    fontWeight: 400,
    fontSynthesis: "none",
    fontSize: Math.round(SIZE[level] * TITLE_SCALE),
    lineHeight: `${SIZE[level] * 1.02}px`,
    letterSpacing: 0,
  };
}

export const titleMid = (level: TitleLevel) => TITLE_TOP + (SIZE[level] * 1.02) / 2;

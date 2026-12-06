import type { CSSProperties } from "react";

export type BackLevel = "first" | "second" | "room";

const FACE: Record<Exclude<BackLevel, "room">, { glyph: string; style: CSSProperties }> = {
  first: {
    glyph: "‹",
    style: { fontFamily: '"Spectral", "Noto Serif SC", serif', fontSize: 26, transform: "translateY(-2.1px)" },
  },
  second: {
    glyph: "←",
    style: { fontFamily: "var(--font-song)", fontSize: 22, transform: "translateY(-0.9px)" },
  },
};

export function BackGlyph({ level, style }: { level: BackLevel; style?: CSSProperties }) {
  if (level === "room") {
    return (
      <svg
        viewBox="0 0 24 24"
        width={18}
        height={18}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        style={{ display: "block", transform: "translateX(0.375px)", ...style }}
      >
        <path d="M15 5l-7 7 7 7" />
      </svg>
    );
  }
  const face = FACE[level];
  return (
    <span aria-hidden="true" style={{ display: "block", lineHeight: 1, ...face.style, ...style }}>
      {face.glyph}
    </span>
  );
}

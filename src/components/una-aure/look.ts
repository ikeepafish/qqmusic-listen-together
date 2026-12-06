import type { CSSProperties } from "react";
import { LOTUS, NIGHT, PINK_TONES } from "../ui/palette.ts";

/** HSL tuple with each channel normalized to 0..1. */
export type HSL = [number, number, number];
export type Ground = { base: HSL; blobs: HSL[] };

const INK_RGB = { day: "93,85,96", night: "236,230,220" } as const;

/** SongTicket paper colors (consistent light paper in both day and night modes). */
export const TICKET = {
  ink: "#5d5560",
  soft: "rgba(93,85,96,.6)",
  faint: "rgba(93,85,96,.45)",
  dash: "rgba(93,85,96,.28)",
  shadow: "drop-shadow(0 1px 2px rgba(60,50,60,.08)) drop-shadow(0 8px 20px rgba(60,50,60,.16))",
} as const;

export const UA_DIM = "rgba(20,16,22,.38)";

export const UA_SHEET_TONE = { main: "var(--ua-ink)", soft: "var(--ua-soft)", keyY: 1 } as const;

const SHEET_GLASS = {
  day: {
    bg: "rgba(255,255,255,.58)",
    shadow: "inset 0 0 0 1px rgba(255,255,255,.72), 0 -10px 40px -14px rgba(60,50,60,.22)",
  },
  night: {
    bg: "rgba(30,28,36,.55)",
    shadow: "inset 0 0 0 .5px rgba(255,255,255,.10), 0 -12px 40px -14px rgba(0,0,0,.6)",
  },
} as const;

export const UA_SHEET_GROUND: CSSProperties = {
  background: "var(--ua-sheet)",
  backdropFilter: "blur(24px) saturate(140%)",
  WebkitBackdropFilter: "blur(24px) saturate(140%)",
  boxShadow: "var(--ua-sheet-shadow)",
};

/** Solid heart accent for liked tracks. */
export const UA_HEART = "#c98d9c";

/** Lyric note author accents (rose-grey for user, mist-blue for AI). */
export const UA_NOTE_INK = { her: "#b9788a", him: "#6f86ad" } as const;

export const UA_EMPTY = { day: "#ece6e8", night: "#2b2a33" } as const;

export const UA_LOTUS_NIGHT = { top: "#3a3045", mid: "#2a2433", end: "#1f1b26" } as const;

export const UA_DEFAULT = {
  base: "#f6f2f6",
  blobs: ["#e9c6dc", "#c9d4ec", "#f0cfd8", "#f3e4c8", "#d6cdea"],
} as const;

export const UA_VEIL = {
  player: {
    day: "linear-gradient(180deg, rgba(255,255,255,.22), rgba(255,255,255,.08))",
    night: "linear-gradient(180deg, rgba(0,0,0,.05), rgba(0,0,0,.12))",
  },
  list: {
    day: "linear-gradient(rgba(255,255,255,.42), rgba(255,255,255,.42))",
    night: "linear-gradient(rgba(12,16,20,.32), rgba(12,16,20,.32))",
  },
} as const;

export const UA_MENU_GROUND = {
  day: "rgba(250,248,249,.86)",
  night: "rgba(43,42,51,.86)",
} as const;

const LIFT_SHADOW = {
  day: "0 8px 20px -10px rgba(60,50,60,.28)",
  night: "0 8px 20px -10px rgba(0,0,0,.5)",
} as const;

const GLASS = {
  day: {
    bg: "rgba(255,255,255,.46)",
    shadow: "inset 0 0 0 .5px rgba(255,255,255,.8), 0 8px 24px -14px rgba(60,50,60,.25)",
  },
  night: {
    bg: "rgba(255,255,255,.10)",
    shadow: "inset 0 0 0 .5px rgba(255,255,255,.12)",
  },
} as const;

const triple = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",");

function waterVars(night: boolean, dayTone: "pink" | "purple" | null): Record<string, string> {
  if (night) {
    return {
      "--ua-petal": NIGHT.ground,
      "--ua-water-soft": NIGHT.soft,
      "--ua-water-ink-rgb": triple(NIGHT.ink),
      "--ua-water-pink-rgb": triple(NIGHT.rose),
      "--ua-water-bright-rgb": triple(NIGHT.bright),
    };
  }
  if (dayTone === null) return {};
  const set = dayTone === "purple" ? LOTUS : PINK_TONES;
  return {
    "--ua-petal": set.hex.petal,
    "--ua-water-soft": set.hex.soft,
    "--ua-water-ink-rgb": set.rgb.ink,
    "--ua-water-pink-rgb": set.rgb.pink,
    "--ua-water-bright-rgb": set.rgb.bright,
  };
}

export function uaVars(night: boolean, dayTone: "pink" | "purple" | null = "pink"): CSSProperties {
  const ink = INK_RGB[night ? "night" : "day"];
  const glass = GLASS[night ? "night" : "day"];
  return {
    ...waterVars(night, dayTone),
    "--ua-ink": `rgb(${ink})`,
    "--ua-ink-rgb": ink,
    "--ua-soft": `rgba(${ink},.6)`,
    "--ua-tag": `rgba(${ink},.45)`,
    "--ua-faint": `rgba(${ink},.38)`,
    "--ua-track": `rgba(${ink},.2)`,
    "--ua-glass": glass.bg,
    "--ua-glass-shadow": glass.shadow,
    "--ua-menu": UA_MENU_GROUND[night ? "night" : "day"],
    "--ua-lift-shadow": LIFT_SHADOW[night ? "night" : "day"],
    "--ua-sheet": SHEET_GLASS[night ? "night" : "day"].bg,
    "--ua-sheet-shadow": SHEET_GLASS[night ? "night" : "day"].shadow,
    "--ua-tile": night ? "rgba(255,255,255,.08)" : "rgba(255,255,255,.9)",
    "--ua-cover-ph": `rgba(${ink},.08)`,
    "--cp-caramel": night ? "rgba(255,255,255,.16)" : "rgba(255,255,255,.62)",
    "--ua-caramel": night ? "rgba(255,255,255,.16)" : "rgba(255,255,255,.62)",
    "--ua-bead": night ? "rgba(255,255,255,.10)" : "rgba(255,255,255,.34)",
    "--ua-knob": night ? "rgba(255,255,255,.22)" : "rgba(255,255,255,.8)",
    "--ua-on-ink": night ? "#141016" : "#faf8f9",
  } as CSSProperties;
}

export const UA = {
  ink: "var(--ua-ink)",
  soft: "var(--ua-soft)",
  tag: "var(--ua-tag)",
  faint: "var(--ua-faint)",
  track: "var(--ua-track)",
  coverPh: "var(--ua-cover-ph)",
  onInk: "var(--ua-on-ink)",
} as const;

export const UA_NUMS: CSSProperties = { fontVariantNumeric: "lining-nums tabular-nums" };

export const UA_GLASS: CSSProperties = {
  background: "var(--ua-glass)",
  boxShadow: "var(--ua-glass-shadow)",
  backdropFilter: "blur(20px)",
  WebkitBackdropFilter: "blur(20px)",
};

const BEAD_GLINT = "radial-gradient(3.2px 1.8px at 11px 5px, rgba(255,255,255,.98) 55%, rgba(255,255,255,0) 100%)";
const BEAD_POOL = "radial-gradient(120% 70% at 50% 120%, rgba(255,255,255,.42), rgba(255,255,255,0) 72%)";
const BEAD_EDGE = "inset 0 0 0 .5px rgba(255,255,255,.6), 0 0 4px -1px rgba(var(--ua-ink-rgb),.2)";

export const UA_DROP: CSSProperties = {
  border: 0,
  background: `${BEAD_GLINT}, ${BEAD_POOL}, var(--ua-bead)`,
  boxShadow: BEAD_EDGE,
  backdropFilter: "blur(6px) saturate(1.25)",
  WebkitBackdropFilter: "blur(6px) saturate(1.25)",
  color: "var(--ua-soft)",
};

export const UA_KNOB: CSSProperties = {
  background: `radial-gradient(2.6px 1.6px at 36% 26%, #fff 55%, rgba(255,255,255,0) 100%), ${BEAD_POOL}, var(--ua-knob)`,
  boxShadow: BEAD_EDGE,
};

export const UA_ROW_KEY: CSSProperties = {
  width: 32,
  height: 40,
  flex: "none",
  border: 0,
  background: "none",
  padding: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: "var(--ua-soft)",
  cursor: "pointer",
};

export const UA_ROW_ICON = 18;

export function hsl([h, s, l]: HSL, a = 1): string {
  return `hsl(${Math.round(h * 3600) / 10} ${Math.round(s * 1000) / 10}% ${Math.round(l * 1000) / 10}% / ${a})`;
}

export const UA_PILL = {
  on: { ...UA_GLASS, color: "var(--ua-ink)" },
  off: {
    background: "transparent",
    boxShadow: "none",
    backdropFilter: "none",
    WebkitBackdropFilter: "none",
    color: "var(--ua-soft)",
  },
} satisfies { on: CSSProperties; off: CSSProperties };

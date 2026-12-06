/**
 * Shared palette tokens used by song tickets, sheets, and lotus expired backdrop.
 */
export const PALETTE = {
  ink: "#4c4045",
  body: "#5a464c",
  soft: "#8c707a",
  faint: "#a8959a",
  rose: "#b57789",
  pink: "#be8493",
  bright: "#d799ab",
  rosePetal: "#fbf4f8",
  petal: "#fdf7f9",
  peachMilk: "#f5e5eb",
  gradientTop: "#f8edf2",
  gradientMid: "#fefbfe",
} as const;

export const PINK_TONES = {
  hex: {
    petal: PALETTE.petal,
    soft: PALETTE.soft,
    rosePetal: PALETTE.rosePetal,
    gradientTop: PALETTE.gradientTop,
    gradientMid: PALETTE.gradientMid,
  },
  rgb: {
    ink: "76,64,69",
    pink: "190,132,147",
    bright: "215,153,171",
    petal: "253,247,249",
  },
} as const;

/** Lotus backdrop tones (used when QQ Music login has expired). */
export const LOTUS = {
  hex: {
    petal: "#f9f5fa",
    soft: PALETTE.soft,
    rosePetal: "#f6f0f9",
    gradientTop: "#efe6f6",
    gradientMid: "#fcfafd",
  },
  rgb: {
    ink: "69,63,76",
    pink: "152,126,174",
    bright: "178,150,200",
    petal: "249,245,250",
  },
} as const;

export const NIGHT = {
  ground: "#1d1519",
  ink: "#ece1e4",
  soft: "#b79ea6",
  rose: "#c98e99",
  bright: "#d89aa7",
} as const;

export const TONE = {
  ink: PALETTE.ink,
  body: PALETTE.body,
  soft: PALETTE.soft,
  faint: PALETTE.faint,
  rose: PALETTE.rose,
  pink: PALETTE.pink,
  bright: PALETTE.bright,
  petal: PALETTE.petal,
  peachMilk: PALETTE.peachMilk,
} as const;

export function tint(key: "petal" | "bright", alpha: number): string {
  const rgb = key === "petal" ? PINK_TONES.rgb.petal : PINK_TONES.rgb.bright;
  return `rgba(${rgb}, ${alpha})`;
}

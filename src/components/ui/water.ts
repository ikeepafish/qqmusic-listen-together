import type { CSSProperties } from "react";
import { DELETE_RED } from "./colors.ts";
import { TONE } from "./palette.ts";

export const DROP_CLASS = "ua-drop";

const BEAD_BASE = "var(--ua-petal, #fdf7f9)";
const GLINT =
  "radial-gradient(3.2px 1.8px at 11px 5px, rgba(255,255,255,.98) 55%, rgba(255,255,255,0) 100%)";
const POOL =
  "radial-gradient(120% 70% at 50% 120%, rgba(255,255,255,.42), rgba(255,255,255,0) 72%)";
const WATER_EDGE =
  "inset 0 1px 0 rgba(93,85,96,.13), inset 0 -1.5px 1.2px -.5px rgba(255,255,255,.95), inset 0 0 0 .5px rgba(255,255,255,.5), 0 1.5px 3px -1px rgba(60,50,60,.18)";
const SEE_THROUGH: CSSProperties = {
  backdropFilter: "blur(6px) saturate(1.25)",
  WebkitBackdropFilter: "blur(6px) saturate(1.25)",
};

export const DROP: CSSProperties = {
  border: 0,
  background: `${GLINT}, ${POOL}, color-mix(in srgb, ${BEAD_BASE} 34%, transparent)`,
  boxShadow: WATER_EDGE,
  ...SEE_THROUGH,
  color: TONE.soft,
};

export const DROP_MAIN: CSSProperties = {
  border: 0,
  background: `${GLINT}, ${POOL}, color-mix(in srgb, ${BEAD_BASE} 46%, transparent)`,
  boxShadow: WATER_EDGE,
  ...SEE_THROUGH,
  color: TONE.ink,
};

export const DROP_FAINT: CSSProperties = {
  border: 0,
  background: `color-mix(in srgb, ${BEAD_BASE} 16%, transparent)`,
  boxShadow:
    "inset 0 0 0 .5px rgba(255,255,255,.62), inset 0 -1px .8px -.5px rgba(255,255,255,.7), 0 1px 2px -1px rgba(60,50,60,.1)",
  color: "rgba(93,85,96,.8)",
};

export const DROP_DANGER: CSSProperties = { ...DROP, color: DELETE_RED };

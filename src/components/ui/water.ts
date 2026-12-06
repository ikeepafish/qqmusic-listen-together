/**
 * Water-drop buttons. Colours come from the theme variables set on `.ua-root` by `uaVars`
 * (day pink / purple, night); `globals.css` gives the pink defaults on `:root`.
 */
import type { CSSProperties } from "react";

import { DELETE_RED } from "./colors.ts";

const BEAD_BASE = "var(--ua-petal, #fdf7f9)";

export const DROP_CLASS = "ua-drop";

const GLINT = "radial-gradient(3.2px 1.8px at 11px 5px, rgba(255,255,255,.98) 55%, rgba(255,255,255,0) 100%)";
const POOL = "radial-gradient(120% 70% at 50% 120%, rgba(255,255,255,.42), rgba(255,255,255,0) 72%)";
const WATER_EDGE = "inset 0 1px 0 rgba(var(--ua-water-ink-rgb),.13), inset 0 -1.5px 1.2px -.5px rgba(255,255,255,.95), inset 0 0 0 .5px rgba(255,255,255,.5), 0 1.5px 3px -1px rgba(var(--ua-water-pink-rgb),.22)";
const SEE_THROUGH: CSSProperties = { backdropFilter: "blur(6px) saturate(1.25)", WebkitBackdropFilter: "blur(6px) saturate(1.25)" };

export const DROP: CSSProperties = {
  border: 0,
  background: `${GLINT}, ${POOL}, color-mix(in srgb, ${BEAD_BASE} 34%, transparent)`,
  boxShadow: WATER_EDGE,
  ...SEE_THROUGH,
  color: "var(--ua-water-soft)",
};

export const DROP_MAIN: CSSProperties = {
  border: 0,
  background: `${GLINT}, ${POOL}, linear-gradient(rgba(var(--ua-water-bright-rgb),.3), rgba(var(--ua-water-bright-rgb),.3)), color-mix(in srgb, ${BEAD_BASE} 40%, transparent)`,
  boxShadow: `${WATER_EDGE}, inset 0 0 0 .5px rgba(var(--ua-water-bright-rgb),.3)`,
  ...SEE_THROUGH,
  color: "var(--ua-water-soft)",
};

export const DROP_OFF: CSSProperties = {
  border: 0,
  background: "rgba(255,255,255,.24)",
  boxShadow: "inset 0 0 0 .5px rgba(255,255,255,.7), 0 0 0 .5px rgba(var(--ua-water-pink-rgb),.14)",
  color: "rgba(140,112,122,.42)",
};

export const DROP_DANGER: CSSProperties = { ...DROP, color: DELETE_RED };

export const DROP_FAINT: CSSProperties = {
  border: 0,
  background: `color-mix(in srgb, ${BEAD_BASE} 16%, transparent)`,
  boxShadow: "inset 0 0 0 .5px rgba(255,255,255,.62), inset 0 -1px .8px -.5px rgba(255,255,255,.7), 0 1px 2px -1px rgba(var(--ua-water-pink-rgb),.12)",
  color: "rgba(140,112,122,.8)",
};

export const DROP_IDLE: CSSProperties = { border: 0, background: "transparent", boxShadow: "none", color: "rgba(140,112,122,.72)" };

export const GROOVE: CSSProperties = {
  background: "rgba(140,112,122,.08)",
  boxShadow: "inset 0 1px 2px rgba(140,112,122,.14), inset 0 0 0 .5px rgba(var(--ua-water-rose-rgb),.2), 0 .5px 0 rgba(255,255,255,.6)",
};

export function switchTrack(on: boolean): CSSProperties {
  return {
    background: on ? "rgba(var(--ua-water-bright-rgb),.46)" : "rgba(140,112,122,.12)",
    boxShadow: on
      ? "inset 0 1px 2.5px rgba(140,112,122,.26), inset 0 0 0 .5px rgba(var(--ua-water-bright-rgb),.35), 0 .5px 0 rgba(255,255,255,.7)"
      : "inset 0 1px 2.5px rgba(140,112,122,.22), inset 0 0 0 .5px rgba(var(--ua-water-rose-rgb),.24), 0 .5px 0 rgba(255,255,255,.7)",
  };
}

export const SWITCH_KNOB: CSSProperties = {
  background: `radial-gradient(2.6px 1.6px at 36% 26%, #fff 55%, rgba(255,255,255,0) 100%), ${POOL}, color-mix(in srgb, ${BEAD_BASE} 78%, transparent)`,
  boxShadow: WATER_EDGE,
};

export const SWITCH_EASE = "cubic-bezier(.34,1.56,.64,1)";

export const MIST_GLASS: CSSProperties = {
  background: "linear-gradient(180deg, rgba(255,255,255,.5), rgba(255,255,255,.32))",
  boxShadow: "inset 0 1px 0 rgba(255,255,255,.9), inset 0 0 0 .5px rgba(255,255,255,.8), 0 6px 18px -12px rgba(140,112,122,.3)",
};

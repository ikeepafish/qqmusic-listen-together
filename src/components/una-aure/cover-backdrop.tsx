import { memo } from "react";

import { LOTUS } from "../ui/palette.ts";
import { hsl, UA_LOTUS_NIGHT, UA_VEIL, type Ground } from "./look.ts";

const SPOTS: [left: number, top: number, w: number, h: number][] = [
  [-22, -10, 92, 42],
  [40, 16, 88, 40],
  [-30, 44, 82, 36],
  [40, 62, 82, 36],
  [6, 84, 92, 30],
];

const SPREAD = 1.25;

function blobs(ground: Ground): string {
  return SPOTS.map(([left, top, w, h], i) => {
    const c = ground.blobs[i]!;
    const rx = (w / 2) * SPREAD;
    const ry = (h / 2) * SPREAD;
    return `radial-gradient(${rx}% ${ry}% at ${left + w / 2}% ${top + h / 2}%, ${hsl(c)} 0%, ${hsl(c, 0.82)} 30%, ${hsl(c, 0.45)} 58%, ${hsl(c, 0.14)} 80%, ${hsl(c, 0)} 100%)`;
  })
    .reverse()
    .join(", ");
}

const lotusGround = (top: string, mid: string, end: string) => `radial-gradient(130% 62% at 50% 0%, ${top} 0%, ${mid} 46%, ${end} 100%)`;
const LOTUS_DAY = { backgroundImage: lotusGround(LOTUS.hex.gradientTop, LOTUS.hex.gradientMid, LOTUS.hex.rosePetal), backgroundColor: LOTUS.hex.rosePetal };
const LOTUS_NIGHT = { backgroundImage: lotusGround(UA_LOTUS_NIGHT.top, UA_LOTUS_NIGHT.mid, UA_LOTUS_NIGHT.end), backgroundColor: UA_LOTUS_NIGHT.end };

function dayGround(image: string, base: string) {
  return { backgroundImage: `url(${image})`, backgroundSize: "100% 100%", backgroundRepeat: "no-repeat", backgroundColor: base };
}

export const CoverBackdrop = memo(function CoverBackdrop({
  ground,
  dayImage,
  night,
  veil,
  lotus,
}: {
  ground: Ground;
  dayImage: string | null;
  night: boolean;
  veil: "player" | "list";
  lotus: boolean;
}) {
  const background = lotus
    ? night
      ? LOTUS_NIGHT
      : LOTUS_DAY
    : !night && dayImage
      ? dayGround(dayImage, hsl(ground.base))
      : { backgroundImage: `${UA_VEIL[veil][night ? "night" : "day"]}, ${blobs(ground)}`, backgroundColor: hsl(ground.base) };
  return (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        height: "var(--ua-cover, 100lvh)",
        pointerEvents: "none",
        zIndex: -1,
        transform: "translateZ(0)",
        ...background,
      }}
    />
  );
});

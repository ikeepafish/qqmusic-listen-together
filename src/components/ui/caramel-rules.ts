import type { CaramelTier } from "../../lib/client/caramel/caramel-pudding.esm.js";

export function caramelHint(
  tier: CaramelTier,
  width: number,
  height: number,
  vw: number,
): CaramelTier | null {
  if ((tier === "tiny" || tier === "press") && width >= vw * 0.7 && height >= 36 && height < 90) {
    return "big";
  }
  return null;
}

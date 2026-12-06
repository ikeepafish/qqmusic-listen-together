// Type declarations for Caramel Pudding (wave2234/caramel-pudding, MIT, see LICENSE-caramel-pudding).
export type CaramelTier = "none" | "tiny" | "press" | "big" | "card" | "pudding";

export interface CaramelPuddingConfig {
  speed: number;
  pudding: boolean;
  caramel: boolean;
  touchDelay: number;
  moveCancel: number;
  menus: boolean;
  hint: ((el: Element, tier: CaramelTier, rect: DOMRect, vw: number) => CaramelTier | null) | null;
}

export interface CaramelPuddingApi {
  config: CaramelPuddingConfig;
  bind(doc?: Document): void;
  unbind(doc?: Document): void;
  tier(el: Element): { t: CaramelTier } | null;
  setSpeed(speed: number): void;
}

declare const CaramelPudding: CaramelPuddingApi | null;
export default CaramelPudding;
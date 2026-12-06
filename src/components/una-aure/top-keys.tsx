import type { CSSProperties, ReactNode } from "react";
import { BackGlyph } from "../ui/back-glyph.tsx";
import { UA } from "./look.ts";
import { setUaNight, useUaNight } from "./night.ts";
import { HomeIcon, NIGHT_MOON, SearchIcon, SettingsIcon } from "./una-icons.tsx";

export const TOP_KEYS_TOP = "calc(8px + env(safe-area-inset-top))";
export const RIGHT_KEYS_NUDGE = 4;
export const KEY_INK_RIGHT = 27;
const SECOND_KEY_IN = 8;

/**
 * Optical subject offsets (x, y) inside each 44x44 top-bar button so every icon's
 * visual subject shares the exact horizontal midline of the page title.
 * - back: ← horizontal bar sits 2.75px high after BackGlyph's own -0.9px nudge
 * - settings: centered sliders (y: 5..19 in 24-grid)
 * - home: house outline spans y: 4.5..20.5 -> +0.4px low at 19px
 * - search: circle centered at (11, 11) -> -0.79px high at 19px; x offset +0.44
 * - notes: dual bubbles centered as a block
 * - moon: crescent body (excluding star) centered at (11.87, 12.88) -> +0.7px low at 19px
 * - sun: circle centered at (12, 12)
 */
const INK_OFF = {
  back: [0, -2.75],
  settings: [0, 0],
  home: [0, 0.4],
  search: [0.44, -0.79],
  notes: [0, 0],
  moon: [0, 0.7],
  sun: [0, 0],
} as const;
type InkKey = keyof typeof INK_OFF;

export function Ink({ k, children }: { k: InkKey; children: ReactNode }) {
  const [dx, dy] = INK_OFF[k];
  return <span style={{ display: "flex", transform: `translate(${-dx}px, ${-dy}px)` }}>{children}</span>;
}

const PAIR_GAP = 16;
const MOON_INK_W = 13.6;

/** Aligns the right-hand secondary key (Search or Notes) so its ink sits PAIR_GAP left of the Moon/Sun ink. */
export function rightSecondKey(size: number, inkW: number): CSSProperties {
  const inkRightFromCellRight = (44 + MOON_INK_W) / 2 + PAIR_GAP - (44 - SECOND_KEY_IN);
  return {
    marginRight: -SECOND_KEY_IN,
    justifyContent: "flex-end",
    paddingRight: inkRightFromCellRight - (size - inkW) / 2,
  };
}

export const SECOND_ICON = { size: 19, search: 13.9, notes: 14.25 } as const;

/** Custom Audimus sun glyph (larger core + longer rays, drawn at 21px with compensated stroke width). */
const UA_SUN = (() => {
  const ray = (deg: number) => {
    const r = (deg * Math.PI) / 180;
    const p = (d: number) => `${(12 + Math.cos(r) * d).toFixed(2)} ${(12 + Math.sin(r) * d).toFixed(2)}`;
    return `M${p(6.5)}L${p(8.8)}`;
  };
  return `M16.3 12a4.3 4.3 0 1 1-8.6 0 4.3 4.3 0 0 1 8.6 0Z${[0, 45, 90, 135, 180, 225, 270, 315].map(ray).join("")}`;
})();

const NIGHT_GLYPH = { moon: { size: 19, stroke: 1.5 }, sun: { size: 21, stroke: (1.5 * 19) / 21 } } as const;

export function NightKey() {
  const night = useUaNight();
  const g = NIGHT_GLYPH[night ? "sun" : "moon"];
  return (
    <button
      type="button"
      aria-label={night ? "回到白天" : "入夜"}
      onClick={() => setUaNight(!night)}
      className="ua-top-btn"
    >
      <Ink k={night ? "sun" : "moon"}>
        <svg
          width={g.size}
          height={g.size}
          viewBox="0 0 24 24"
          fill="none"
          stroke={UA.ink}
          strokeWidth={g.stroke}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d={night ? UA_SUN : NIGHT_MOON} />
        </svg>
      </Ink>
    </button>
  );
}

export function LeftKeys({
  level,
  onBack,
  onHome,
}: {
  level: "first" | "second";
  onBack: () => void;
  onHome?: () => void;
}) {
  return (
    <div data-cp-group="off" style={{ display: "flex", flexDirection: "row", alignItems: "center" }}>
      <button
        type="button"
        aria-label="返回"
        onClick={onBack}
        className="ua-top-btn"
        style={{ justifyContent: "flex-start", paddingLeft: 10, color: UA.ink }}
      >
        {level === "second" ? (
          <Ink k="back">
            <BackGlyph level="second" />
          </Ink>
        ) : (
          <BackGlyph level={level} />
        )}
      </button>
      {onHome && (
        <button
          type="button"
          aria-label="回首页"
          onClick={onHome}
          className="ua-top-btn"
          style={{ justifyContent: "flex-start", paddingLeft: 9, marginLeft: -SECOND_KEY_IN }}
        >
          <Ink k="home">
            <HomeIcon size={19} color={UA.ink} />
          </Ink>
        </button>
      )}
    </div>
  );
}

export function RightKeys({ onSearch }: { onSearch?: () => void }) {
  return (
    <div data-cp-group="off" style={{ display: "flex", flexDirection: "row", alignItems: "center" }}>
      {onSearch && (
        <button
          type="button"
          aria-label="搜索"
          onClick={onSearch}
          className="ua-top-btn"
          style={rightSecondKey(SECOND_ICON.size, SECOND_ICON.search)}
        >
          <Ink k="search">
            <SearchIcon size={SECOND_ICON.size} color={UA.ink} />
          </Ink>
        </button>
      )}
      <NightKey />
    </div>
  );
}

/** Top keys on the Home screen: Settings on the left, Search + Day/Night on the right. */
export function HomeTopKeys({
  onOpenSettings,
  onSearch,
}: {
  onOpenSettings: () => void;
  onSearch: () => void;
}) {
  return (
    <>
      <div data-cp-group="off" style={{ position: "absolute", left: 16 - RIGHT_KEYS_NUDGE, top: TOP_KEYS_TOP, zIndex: 2 }}>
        <button type="button" aria-label="设置" onClick={onOpenSettings} className="ua-top-btn">
          <Ink k="settings">
            <SettingsIcon size={19} color={UA.ink} />
          </Ink>
        </button>
      </div>
      <div data-cp-group="off" style={{ position: "absolute", right: 16 - RIGHT_KEYS_NUDGE, top: TOP_KEYS_TOP, zIndex: 2 }}>
        <RightKeys onSearch={onSearch} />
      </div>
    </>
  );
}

export function RowKeys({
  onBack,
  onHome,
  right,
}: {
  onBack: () => void;
  onHome?: () => void;
  right?: ReactNode;
}) {
  return (
    <div
      data-cp-group="off"
      style={{
        flex: "none",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: `${TOP_KEYS_TOP} 16px 0`,
      }}
    >
      <LeftKeys level="second" onBack={onBack} {...(onHome ? { onHome } : {})} />
      <div style={{ display: "flex", alignItems: "center", marginRight: -RIGHT_KEYS_NUDGE }}>
        {right}
        <NightKey />
      </div>
    </div>
  );
}

export function TopKeys({
  level,
  onBack,
  onHome,
  onSearch,
}: {
  level: "first" | "second";
  onBack: () => void;
  onHome?: () => void;
  onSearch?: () => void;
}) {
  return (
    <>
      <div data-cp-group="off" style={{ position: "absolute", left: 16, top: TOP_KEYS_TOP, zIndex: 2 }}>
        <LeftKeys level={level} onBack={onBack} {...(onHome ? { onHome } : {})} />
      </div>
      <div data-cp-group="off" style={{ position: "absolute", right: 16 - RIGHT_KEYS_NUDGE, top: TOP_KEYS_TOP, zIndex: 2 }}>
        <RightKeys {...(onSearch ? { onSearch } : {})} />
      </div>
    </>
  );
}

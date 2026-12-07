import { BackGlyph } from "../ui/back-glyph.tsx";
import { UA } from "./look.ts";
import { setUaNight, useUaNight } from "./night.ts";
import { HomeIcon, NIGHT_MOON, SearchIcon, SettingsIcon } from "./una-icons.tsx";

/** The second left key goes back to the home page; the player shell registers how. */
let goHome: () => void = () => {};
export function setGoHome(fn: () => void): void {
  goHome = fn;
}

export const TOP_KEYS_TOP = "calc(8px + env(safe-area-inset-top))";

export const RIGHT_KEYS_NUDGE = 4;
export const KEY_INK_RIGHT = 27;

const SECOND_KEY_IN = 8;

const INK_OFF = {
  // ← is text: iPhone Safari draws it ~1px higher than desktop WebKit, so it goes 1px lower than measured there
  // to sit on the home icon's centre and the moon's crescent (measured on an iPhone screenshot).
  back: [0, -3.75],
  home: [0, 0.4],
  settings: [0, 0],
  search: [0.44, -0.79],
  notes: [0, 0],
  moon: [0, 0.7],
  sun: [0, 0],
} as const;
type InkKey = keyof typeof INK_OFF;

export function Ink({ k, children }: { k: InkKey; children: React.ReactNode }) {
  const [dx, dy] = INK_OFF[k];
  return <span style={{ display: "flex", transform: `translate(${-dx}px, ${-dy}px)` }}>{children}</span>;
}

const PAIR_GAP = 16;
const MOON_INK_W = 13.6;

export function rightSecondKey(size: number, inkW: number): React.CSSProperties {
  const inkRightFromCellRight = (44 + MOON_INK_W) / 2 + PAIR_GAP - (44 - SECOND_KEY_IN);
  return { marginRight: -SECOND_KEY_IN, justifyContent: "flex-end", paddingRight: inkRightFromCellRight - (size - inkW) / 2 };
}

export const SECOND_ICON = { size: 19, search: 13.9, notes: 14.25 } as const;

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
        <svg width={g.size} height={g.size} viewBox="0 0 24 24" fill="none" stroke={UA.ink} strokeWidth={g.stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={night ? UA_SUN : NIGHT_MOON} />
        </svg>
      </Ink>
    </button>
  );
}

export function LeftKeys({ level, onBack }: { level: "first" | "second"; onBack: () => void }) {
  return (
    <div data-cp-group="off" style={{ display: "flex", flexDirection: "row", alignItems: "center" }}>
      <button type="button" aria-label="返回" onClick={onBack} className="ua-top-btn" style={{ justifyContent: "flex-start", paddingLeft: 10, color: UA.ink }}>
        {level === "second" ? (
          <Ink k="back">
            <BackGlyph level="second" />
          </Ink>
        ) : (
          <BackGlyph level={level} />
        )}
      </button>
      <button
        type="button"
        aria-label="回首页"
        onClick={() => goHome()}
        className="ua-top-btn"
        style={{ justifyContent: "flex-start", paddingLeft: 9, marginLeft: -SECOND_KEY_IN }}
      >
        <Ink k="home">
          <HomeIcon size={19} color={UA.ink} />
        </Ink>
      </button>
    </div>
  );
}

export function RightKeys({ onSearch }: { onSearch?: () => void }) {
  return (
    <div data-cp-group="off" style={{ display: "flex", flexDirection: "row", alignItems: "center" }}>
      {onSearch && (
        <button type="button" aria-label="搜索" onClick={onSearch} className="ua-top-btn" style={rightSecondKey(SECOND_ICON.size, SECOND_ICON.search)}>
          <Ink k="search">
            <SearchIcon size={SECOND_ICON.size} color={UA.ink} />
          </Ink>
        </button>
      )}
      <NightKey />
    </div>
  );
}

/** Home page: settings where other pages have the back key, search + day / night on the right. */
export function HomeTopKeys({ onOpenSettings, onSearch }: { onOpenSettings: () => void; onSearch: () => void }) {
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

export function RowKeys({ onBack, right }: { onBack: () => void; right?: React.ReactNode }) {
  return (
    <div data-cp-group="off" style={{ flex: "none", display: "flex", justifyContent: "space-between", alignItems: "center", padding: `${TOP_KEYS_TOP} 16px 0` }}>
      <LeftKeys level="second" onBack={onBack} />
      <div style={{ display: "flex", alignItems: "center", marginRight: -RIGHT_KEYS_NUDGE }}>
        {right}
        <NightKey />
      </div>
    </div>
  );
}

export function TopKeys({ level, onBack, onSearch }: { level: "first" | "second"; onBack: () => void; onSearch?: () => void }) {
  return (
    <>
      <div data-cp-group="off" style={{ position: "absolute", left: 16, top: TOP_KEYS_TOP, zIndex: 2 }}>
        <LeftKeys level={level} onBack={onBack} />
      </div>
      <div data-cp-group="off" style={{ position: "absolute", right: 16 - RIGHT_KEYS_NUDGE, top: TOP_KEYS_TOP, zIndex: 2 }}>
        <RightKeys {...(onSearch ? { onSearch } : {})} />
      </div>
    </>
  );
}

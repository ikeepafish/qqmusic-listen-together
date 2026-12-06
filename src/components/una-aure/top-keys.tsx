import type { ReactNode } from "react";
import { BackGlyph } from "../ui/back-glyph.tsx";
import { UA } from "./look.ts";
import { setUaNight, useUaNight } from "./night.ts";
import { HomeIcon, NIGHT_MOON, NIGHT_SUN, SearchIcon, SettingsIcon } from "./una-icons.tsx";

export const TOP_KEYS_TOP = "calc(8px + env(safe-area-inset-top))";
export const RIGHT_KEYS_NUDGE = 4;
export const KEY_INK_RIGHT = 27;
const SECOND_KEY_IN = 8;
export const KEY_ICON_LIFT = 2;

export function Lift({ children }: { children: ReactNode }) {
  return <span style={{ display: "flex", transform: `translateY(-${KEY_ICON_LIFT}px)` }}>{children}</span>;
}

export function NightKey() {
  const night = useUaNight();
  return (
    <button
      type="button"
      aria-label={night ? "回到白天" : "入夜"}
      onClick={() => setUaNight(!night)}
      className="ua-top-btn"
    >
      <svg
        width={20}
        height={20}
        viewBox="0 0 24 24"
        fill="none"
        stroke={UA.ink}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        style={{ transform: `translateY(-${KEY_ICON_LIFT}px)` }}
      >
        <path d={night ? NIGHT_SUN : NIGHT_MOON} />
      </svg>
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
        <BackGlyph level={level} />
      </button>
      {onHome && (
        <button
          type="button"
          aria-label="回首页"
          onClick={onHome}
          className="ua-top-btn"
          style={{ justifyContent: "flex-start", paddingLeft: 9, marginLeft: -SECOND_KEY_IN }}
        >
          <Lift>
            <HomeIcon size={20} color={UA.ink} />
          </Lift>
        </button>
      )}
    </div>
  );
}

export function RightKeys({ onSearch }: { onSearch?: () => void }) {
  return (
    <div data-cp-group="off" style={{ display: "flex", flexDirection: "row", alignItems: "center" }}>
      {onSearch && (
        <button type="button" aria-label="搜索" onClick={onSearch} className="ua-top-btn" style={{ marginRight: -SECOND_KEY_IN }}>
          <Lift>
            <SearchIcon size={20} color={UA.ink} />
          </Lift>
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
          <Lift>
            <SettingsIcon size={20} color={UA.ink} />
          </Lift>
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
      <div style={{ display: "flex", alignItems: "center" }}>
        <button
          type="button"
          aria-label="返回"
          onClick={onBack}
          className="ua-top-btn"
          style={{ justifyContent: "flex-start", paddingLeft: 10, color: UA.ink }}
        >
          <BackGlyph level="second" />
        </button>
        {onHome && (
          <button type="button" aria-label="回首页" onClick={onHome} className="ua-top-btn">
            <Lift>
              <HomeIcon size={20} color={UA.ink} />
            </Lift>
          </button>
        )}
      </div>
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

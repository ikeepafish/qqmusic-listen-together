import type { CSSProperties, ReactNode } from "react";
import { SHEET_ACCENT, SHEET_FAINT } from "./sheet.tsx";
import { DROP_FAINT, DROP_MAIN } from "./water.ts";

export type PillOption<T extends string> = { value: T; label: string };
export type PillSkin = { on: CSSProperties; off: CSSProperties };

export function PillPick<T extends string>({
  options,
  value,
  onPick,
  label,
  font,
  pad,
  style,
  skin,
}: {
  options: readonly PillOption<T>[];
  value: T;
  onPick: (value: T) => void;
  label: string;
  font?: string;
  pad?: string;
  style?: CSSProperties;
  skin?: PillSkin;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      data-cp-group=""
      style={{ flex: "none", display: "flex", gap: 2, ...style }}
    >
      {options.map((option) => (
        <Pill
          key={option.value}
          radio
          on={option.value === value}
          onPress={() => option.value !== value && onPick(option.value)}
          font={font}
          pad={pad}
          skin={skin}
        >
          {option.label}
        </Pill>
      ))}
    </div>
  );
}

export function Pill({
  on,
  onPress,
  radio = false,
  font = "14px/1 var(--font-system)",
  pad = "7px 10px",
  skin,
  children,
}: {
  on: boolean;
  onPress: () => void;
  radio?: boolean;
  font?: string;
  pad?: string;
  skin?: PillSkin;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      {...(radio ? { role: "radio", "aria-checked": on } : { "aria-pressed": on })}
      onClick={onPress}
      onTouchStart={() => undefined}
      onMouseDown={(event) => event.preventDefault()}
      style={{
        flex: "none",
        border: 0,
        borderRadius: 999,
        ...(on ? DROP_MAIN : DROP_FAINT),
        padding: pad,
        cursor: "pointer",
        font,
        color: on ? SHEET_ACCENT : SHEET_FAINT,
        WebkitTapHighlightColor: "transparent",
        ...(skin ? (on ? skin.on : skin.off) : {}),
      }}
    >
      {children}
    </button>
  );
}

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

export const LIVE_MS = 350;

export function useSearchKey(
  initial = "",
  onQuery?: (q: string) => void,
  { live = true }: { live?: boolean } = {},
) {
  const [draft, setDraftRaw] = useState(initial);
  const [query, setQuery] = useState(initial.trim());
  const queryRef = useRef(initial.trim());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onQueryRef = useRef(onQuery);

  useEffect(() => {
    onQueryRef.current = onQuery;
  }, [onQuery]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const commit = (q: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (q === queryRef.current) return;
    queryRef.current = q;
    setQuery(q);
    onQueryRef.current?.(q);
  };

  return {
    draft,
    setDraft: (value: string) => {
      setDraftRaw(value);
      const q = value.trim();
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (!q) commit("");
      else if (live) timer.current = setTimeout(() => commit(q), LIVE_MS);
    },
    query,
    filled: draft !== "",
    go: () => commit(draft.trim()),
    clear: () => {
      setDraftRaw("");
      commit("");
    },
  };
}

export type SearchKeyState = ReturnType<typeof useSearchKey>;

export function letGoOfBox() {
  const el = document.activeElement;
  if (el instanceof HTMLElement) el.blur();
}

export function searchOnEnter(go: () => void) {
  return (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.blur();
    go();
  };
}

export function SearchGlyph({ done, size = 18 }: { done: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      aria-hidden
      style={{ display: "block", flex: "none" }}
    >
      {done ? (
        <path d="M6 6l12 12M18 6L6 18" />
      ) : (
        <>
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="M15.5 15.5L20 20" />
        </>
      )}
    </svg>
  );
}

const KEY_BUTTON: CSSProperties = {
  flex: "none",
  margin: -6,
  padding: 6,
  border: 0,
  background: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

export function ClearKey({
  onClear,
  size = 18,
  color,
  className,
}: {
  onClear: () => void;
  size?: number;
  color?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={className ?? "ua-tap"}
      aria-label="清空"
      onTouchStart={() => undefined}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClear}
      style={{ ...KEY_BUTTON, color: color ?? "currentColor", opacity: 0.75 }}
    >
      <SearchGlyph done size={size - 2} />
    </button>
  );
}

export function SearchKey({
  filled,
  onFind,
  onClear,
  size = 18,
  color,
  className,
  style,
  disabled,
}: {
  filled: boolean;
  onFind: () => void;
  onClear: () => void;
  size?: number;
  color?: string;
  className?: string;
  style?: CSSProperties;
  disabled?: boolean;
}) {
  return (
    <span style={{ flex: "none", display: "flex", alignItems: "center", gap: 14, ...style }}>
      {filled && <ClearKey onClear={onClear} size={size} color={color} className={className} />}
      <button
        type="button"
        className={className ?? "ua-tap"}
        aria-label="搜"
        disabled={disabled}
        onTouchStart={() => undefined}
        onClick={() => {
          letGoOfBox();
          onFind();
        }}
        style={{ ...KEY_BUTTON, color: color ?? "currentColor" }}
      >
        <SearchGlyph done={false} size={size} />
      </button>
    </span>
  );
}

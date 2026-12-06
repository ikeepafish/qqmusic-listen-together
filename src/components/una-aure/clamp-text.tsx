import { useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";

export function ClampText({
  text,
  lines = 3,
  lineHeight,
  style,
  keyStyle,
}: {
  text: string;
  lines?: number;
  lineHeight: number;
  style?: CSSProperties;
  keyStyle?: CSSProperties;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [over, setOver] = useState(false);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const check = () => setOver(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, open, lines]);

  const flip = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setOpen((v) => !v);
  };
  const folded = over && !open;
  const mask = folded
    ? `linear-gradient(#000,#000) 0 0/100% calc(100% - ${lineHeight}px) no-repeat, linear-gradient(to left, transparent 0 40px, #000 64px) 0 100%/100% ${lineHeight}px no-repeat`
    : undefined;

  return (
    <span style={{ display: "block", minWidth: 0, ...style }}>
      <span style={{ display: "block", position: "relative" }}>
        <span
          ref={ref}
          style={{
            display: open ? "block" : "-webkit-box",
            WebkitLineClamp: open ? undefined : lines,
            WebkitBoxOrient: "vertical",
            overflow: open ? "visible" : "hidden",
            lineHeight: `${lineHeight}px`,
            overflowWrap: "anywhere",
            whiteSpace: "pre-wrap",
            ...(mask ? { WebkitMask: mask, mask } : null),
          }}
        >
          {text}
        </span>
        {folded && (
          <span
            role="button"
            tabIndex={0}
            onClick={flip}
            style={{ position: "absolute", right: 0, bottom: 0, lineHeight: `${lineHeight}px`, cursor: "pointer", ...keyStyle }}
          >
            展开
          </span>
        )}
      </span>
      {open && over && (
        <span
          role="button"
          tabIndex={0}
          onClick={flip}
          style={{ display: "block", textAlign: "right", lineHeight: `${lineHeight}px`, cursor: "pointer", ...keyStyle }}
        >
          收起
        </span>
      )}
    </span>
  );
}

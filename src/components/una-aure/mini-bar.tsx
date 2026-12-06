import { memo } from "react";
import type { Entry } from "../../lib/una-aure/types.ts";
import { Mid } from "./mid-text.tsx";
import { UA, UA_GLASS } from "./look.ts";
import { usePos } from "./pos-store.ts";
import { NextIcon, PauseIcon, PlayIcon, PrevIcon } from "./una-icons.tsx";

const KEY = {
  width: 32,
  height: 44,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  border: 0,
  background: "none",
  cursor: "pointer",
} as const;

export const MiniBar = memo(function MiniBar({
  entry,
  playing,
  onOpen,
  onPrev,
  onToggle,
  onNext,
}: {
  entry: Entry | undefined;
  playing: boolean;
  onOpen: () => void;
  onPrev: () => void;
  onToggle: () => void;
  onNext: () => void;
}) {
  const pos = usePos();
  if (!entry) return null;
  const coverUrl = entry.song.album ? `/api/una-aure?op=cover&id=${encodeURIComponent(entry.song.album)}` : "";
  const pct = entry.song.seconds > 0 ? Math.min(100, Math.max(0, (pos / entry.song.seconds) * 100)) : 0;

  return (
    <div
      style={{
        position: "fixed",
        left: "max(26px, env(safe-area-inset-left))",
        right: "max(26px, env(safe-area-inset-right))",
        bottom: "calc(20px + env(safe-area-inset-bottom))",
        height: 62,
        borderRadius: 16,
        display: "flex",
        alignItems: "center",
        gap: 2,
        padding: "0 8px",
        boxSizing: "border-box",
        ...UA_GLASS,
        overflow: "hidden",
        zIndex: 20,
      }}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label="打开播放器"
        style={{
          flex: 1,
          minWidth: 0,
          height: "100%",
          display: "flex",
          alignItems: "center",
          border: 0,
          background: "none",
          padding: 0,
          textAlign: "left",
          color: UA.ink,
          cursor: "pointer",
        }}
      >
        <span style={{ position: "relative", width: 46, height: 46, flex: "none" }}>
          <span
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: 46,
              height: 46,
              borderRadius: 5,
              overflow: "hidden",
              background: UA.coverPh,
              boxShadow: "0 2px 8px rgba(0,0,0,.14)",
            }}
          >
            {coverUrl && (
              <img
                src={coverUrl}
                alt=""
                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
              />
            )}
          </span>
        </span>
        <span
          style={{
            flex: 1,
            minWidth: 0,
            marginLeft: 12,
            fontSize: 14.5,
            overflow: "hidden",
            textOverflow: "ellipsis",
            display: "-webkit-box",
            WebkitLineClamp: 1,
            WebkitBoxOrient: "vertical",
          }}
        >
          <Mid>{`${entry.song.title} - ${entry.song.artist}`}</Mid>
        </span>
      </button>

      <button type="button" onClick={onPrev} aria-label="上一首" style={KEY}>
        <PrevIcon size={19} color={UA.ink} />
      </button>
      <button type="button" onClick={onToggle} aria-label={playing ? "暂停" : "播放"} style={KEY}>
        {playing ? <PauseIcon size={22} color={UA.ink} /> : <PlayIcon size={22} color={UA.ink} />}
      </button>
      <button type="button" onClick={onNext} aria-label="下一首" style={KEY}>
        <NextIcon size={19} color={UA.ink} />
      </button>

      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: 2,
          background: `linear-gradient(90deg, ${UA.ink} 0 ${pct}%, ${UA.track} ${pct}%)`,
        }}
      />
    </div>
  );
});

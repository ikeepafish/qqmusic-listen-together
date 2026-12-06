import { useCallback, useEffect, useState } from "react";
import { getJson } from "../../lib/client/api.ts";
import { formatTicketStamp } from "../../lib/time.ts";
import { UA, UA_GLASS, UA_NUMS } from "./look.ts";
import { SubTopBar } from "./views-library.tsx";

type PlayTraceRow = {
  id: number;
  at: number;
  kind: string;
  vis: string;
  detail: string;
};

export function DebugView({
  onBack,
  onHome,
}: {
  onBack: () => void;
  onHome: () => void;
}) {
  const [events, setEvents] = useState<PlayTraceRow[] | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await getJson<{ events: PlayTraceRow[] }>("/api/debug/una-play");
    setLoading(false);
    if (r.ok && r.data?.events) setEvents(r.data.events);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <SubTopBar title="Trace" sub="播放排查记录" onBack={onBack} onHome={onHome} />
      <div
        className="ua-scroll"
        style={{
          padding: "4px 22px calc(104px + env(safe-area-inset-bottom))",
          display: "flex",
          flexDirection: "column",
          gap: 10,
          ...UA_NUMS,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 12, color: UA.soft }}>
            {events ? `最近 ${events.length} 条记录` : "加载中…"}
          </span>
          <button type="button" className="ua-water" disabled={loading} onClick={() => void load()}>
            {loading ? "…" : "刷新"}
          </button>
        </div>

        {events && events.length === 0 && (
          <div style={{ padding: "28px 0 0", textAlign: "center", font: "11px/1.4 var(--font-wenkai)", color: UA.soft }}>
            暂无播放排查记录
          </div>
        )}

        {(events ?? []).map((ev) => (
          <div
            key={ev.id}
            style={{
              ...UA_GLASS,
              borderRadius: 14,
              padding: "10px 14px",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 11.5 }}>
              <span style={{ fontFamily: "var(--font-mono)", color: UA.ink }}>{ev.kind}</span>
              <span style={{ color: UA.soft }}>
                {ev.vis ? `${ev.vis} · ` : ""}
                {formatTicketStamp(ev.at)}
              </span>
            </div>
            {ev.detail && <div style={{ fontSize: 12, color: UA.soft, wordBreak: "break-all" }}>{ev.detail}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

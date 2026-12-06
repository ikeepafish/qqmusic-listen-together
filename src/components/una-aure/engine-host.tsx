import { useEffect, useRef } from "react";
import {
  attachAudio,
  audioEvents,
  audioPlaying,
  refreshHome,
  refreshLive,
  reportProgress,
  una,
  useEngine,
} from "./engine.ts";

const FOREGROUND_POLL_MS = 8_000;
const BACKGROUND_POLL_MS = 15_000;

export function UnaEngineHost() {
  const ref = useRef<HTMLAudioElement | null>(null);
  const { player } = useEngine();
  const cur = player.queue[player.index];

  useEffect(() => {
    attachAudio(ref.current);
    return () => attachAudio(null);
  }, []);

  // Poll on startup, visibility restore, foreground fallback (8s), and background playback (15s)
  useEffect(() => {
    const run = () => {
      if (document.visibilityState === "visible") void refreshLive();
    };
    const runHidden = () => {
      if (document.visibilityState !== "visible" && audioPlaying()) void refreshLive();
    };
    const t0 = window.setTimeout(run, 0);
    const timer = window.setInterval(run, FOREGROUND_POLL_MS);
    const hiddenTimer = window.setInterval(runHidden, BACKGROUND_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshLive();
        void refreshHome();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(timer);
      window.clearInterval(hiddenTimer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Real-time SSE notifications from `/api/events` whenever AI or background tasks mutate Una Aure state
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let closed = false;

    const connect = () => {
      if (closed) return;
      es = new EventSource("/api/events");
      es.addEventListener("nudge", (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data || "{}") as { kind?: string };
          if (data.kind === "home") {
            void refreshHome();
          } else if (data.kind === "live") {
            void refreshLive();
          } else {
            void refreshLive();
            void refreshHome();
          }
        } catch {
          void refreshLive();
          void refreshHome();
        }
      });
      es.onerror = () => {
        es?.close();
        es = null;
        if (!closed && reconnectTimer === null) {
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 4000);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      es?.close();
    };
  }, []);

  // Report playback progress every 5 seconds while playing
  useEffect(() => {
    if (!cur || !player.play) return;
    const timer = window.setInterval(reportProgress, 5000);
    return () => window.clearInterval(timer);
  }, [cur, player.play]);

  // Lock-screen / Control Center Media Session metadata & controls
  const song = cur?.song;
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    if (!song) {
      ms.metadata = null;
      ms.playbackState = "none";
      return;
    }
    ms.metadata = new MediaMetadata({
      title: song.title,
      artist: song.artist,
      album: song.albumName ?? "",
      artwork: song.album
        ? [
            {
              src: `/api/una-aure?op=cover&id=${encodeURIComponent(song.album)}&size=s`,
              sizes: "150x150",
              type: "image/jpeg",
            },
            {
              src: `/api/una-aure?op=cover&id=${encodeURIComponent(song.album)}`,
              sizes: "500x500",
              type: "image/jpeg",
            },
          ]
        : [],
    });
  }, [song]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    navigator.mediaSession.playbackState = cur ? (player.play ? "playing" : "paused") : "none";
  }, [cur, player.play]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ["play", () => una.play()],
      ["pause", () => una.pause()],
      ["previoustrack", () => una.prev()],
      ["nexttrack", () => una.next()],
      ["seekto", (d) => Number.isFinite(d.seekTime) && una.seek(d.seekTime!)],
    ];
    for (const [action, fn] of handlers) {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        // Ignore unsupported actions
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          ms.setActionHandler(action, null);
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  return (
    <audio
      ref={ref}
      preload="auto"
      onLoadedMetadata={() => {
        audioEvents.loadedMetadata();
        setPositionState(ref.current);
      }}
      onTimeUpdate={() => audioEvents.timeUpdate()}
      onSeeked={() => setPositionState(ref.current)}
      onPlaying={() => {
        audioEvents.playing();
        setPositionState(ref.current);
      }}
      onPause={() => audioEvents.pause()}
      onEnded={() => audioEvents.ended()}
      onError={() => audioEvents.error()}
    />
  );
}

function setPositionState(el: HTMLAudioElement | null): void {
  if (!el || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  const duration = el.duration;
  if (!Number.isFinite(duration) || duration <= 0) return;
  try {
    navigator.mediaSession.setPositionState({
      duration,
      position: Math.min(duration, Math.max(0, el.currentTime)),
      playbackRate: el.playbackRate || 1,
    });
  } catch {
    // Ignore
  }
}

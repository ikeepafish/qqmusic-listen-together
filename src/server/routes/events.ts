import { Hono } from "hono";
import { onUnaEvent } from "../../lib/una-aure/events.ts";

export const eventsRoutes = new Hono();

const activeCleanups = new Set<() => void>();

export function closeAllEventStreams(): void {
  for (const fn of [...activeCleanups]) {
    fn();
  }
  activeCleanups.clear();
}

eventsRoutes.get("/", (c) => {
  const encoder = new TextEncoder();
  let cleanupFn: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (raw: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(raw));
        } catch {
          cleanup();
        }
      };

      const off = onUnaEvent((kind) => {
        send(`event: nudge\ndata: ${JSON.stringify({ kind })}\n\n`);
      });

      const timer = setInterval(() => {
        send(": keepalive\n\n");
      }, 20_000);
      timer.unref();

      const cleanup = () => {
        if (closed) return;
        closed = true;
        off();
        clearInterval(timer);
        activeCleanups.delete(cleanup);
        try {
          controller.close();
        } catch {
          // Already closed
        }
      };

      cleanupFn = cleanup;
      activeCleanups.add(cleanup);
      c.req.raw.signal?.addEventListener("abort", cleanup, { once: true });
      send("event: ready\ndata: {}\n\n");
    },
    cancel() {
      cleanupFn?.();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
});

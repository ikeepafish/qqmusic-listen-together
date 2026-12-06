import { Hono } from "hono";
import { getDb } from "../../lib/db.ts";
import { notePlayTrace, recentPlayTrace } from "../../lib/una-aure/trace.ts";

export const debugRoutes = new Hono();

debugRoutes.get("/una-play", (c) => {
  return c.json({ events: recentPlayTrace(getDb()) }, 200, { "Cache-Control": "no-store" });
});

debugRoutes.post("/una-play", async (c) => {
  let body: { events?: unknown } | null = null;
  try {
    body = (await c.req.json()) as { events?: unknown };
  } catch {
    body = null;
  }
  return c.json({ ok: true, n: notePlayTrace(getDb(), body?.events) });
});

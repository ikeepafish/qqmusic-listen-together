import { serve } from "@hono/node-server";
import { closeDb, getDb } from "../lib/db.ts";
import { startScheduler, stopScheduler } from "../lib/una-aure/scheduler.ts";
import { webStart } from "../lib/una-aure/store.ts";
import { createApp } from "./app.ts";
import { ensureSetupCode, formatSetupCode } from "./auth.ts";
import { closeMcpSessions } from "./mcp.ts";
import { closeAllEventStreams } from "./routes/events.ts";

const port = Number(process.env.PORT) || 3000;
const hostname = process.env.HOST?.trim() || "0.0.0.0";

const db = getDb();
webStart(db);
startScheduler();

const app = createApp();
const server = serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.info(`[audimus] Listening on http://${info.address}:${info.port}`);
  const code = ensureSetupCode(db);
  if (code && !process.env.SETUP_CODE) {
    console.info(`[audimus] 设置码 / setup code: ${formatSetupCode(code)}（第一次设密码时填，设好后失效）`);
  }
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  stopScheduler();
  closeAllEventStreams();
  await closeMcpSessions().catch(() => {});
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  setTimeout(() => {
    closeDb();
    process.exit(0);
  }, 3_000).unref();
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDataDir = mkdtempSync(join(tmpdir(), "audimus-test-"));
process.env.DATA_DIR = tempDataDir;

process.on("exit", () => {
  try {
    rmSync(tempDataDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors on exit
  }
});

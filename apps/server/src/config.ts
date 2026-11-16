import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

export const config = {
  host: process.env.HOST ?? "0.0.0.0",
  port: Number(process.env.PORT ?? 8787),
  oscHost: process.env.OSC_HOST ?? "127.0.0.1",
  oscPort: Number(process.env.OSC_PORT ?? 7000),
  tdWsPath: process.env.TD_WS_PATH ?? "/td",
  browserWsPath: process.env.BROWSER_WS_PATH ?? "/ws",
  databasePath:
    process.env.DATABASE_URL?.replace(/^file:/, "") ??
    path.join(root, "data", "Handoff.db"),
  timezone: process.env.TIMEZONE ?? "America/New_York",
  schedulerIntervalMs: 30_000,
  paramThrottleMs: 33,
};

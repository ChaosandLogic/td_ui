import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import cors from "@fastify/cors";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import { config } from "./config.js";
import { createDb } from "./db/index.js";
import { Registry } from "./registry.js";
import { OscSender } from "./td/osc.js";
import { PreviewRelay } from "./td/preview.js";
import { TdLink } from "./td/link.js";
import { ConfigStore } from "./services/configStore.js";
import { PresetService } from "./services/presets.js";
import { ColourRampService } from "./services/colourRamps.js";
import { PlaylistService } from "./services/playlists.js";
import { ScheduleService } from "./services/schedules.js";
import { SettingsService } from "./services/settings.js";
import { AuthService } from "./services/auth.js";
import { Scheduler } from "./scheduler.js";
import { PlaylistPlayer } from "./playlistPlayer.js";
import { registerRoutes } from "./api/routes.js";
import { registerBrowserWs } from "./api/browserWs.js";
import { registerAuth } from "./api/auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const db = createDb();
  const registry = new Registry();
  const osc = new OscSender();
  osc.connect();
  registry.setOscReady(true);

  const preview = new PreviewRelay();
  const configStore = new ConfigStore(db);
  const settings = new SettingsService(db);
  const auth = new AuthService(settings);
  const colourRamps = new ColourRampService(db, settings);
  const presets = new PresetService(db, registry, osc);
  presets.setColourRampService(colourRamps);
  const schedules = new ScheduleService(db);
  const playlists = new PlaylistService(db, presets, schedules);
  const playlistPlayer = new PlaylistPlayer(playlists, presets);
  const scheduler = new Scheduler(schedules, presets, settings);
  scheduler.setPlaylistPlayer(playlistPlayer);
  scheduler.setPlaylistService(playlists);
  const tdLink = new TdLink(registry, osc, preview, configStore);
  preview.setDemandHandler((stream) => {
    osc.setPreviewStream(stream);
    tdLink.sendPreviewStream(stream);
  });
  colourRamps.setPushHandler((state) => tdLink.sendRampState(state));
  tdLink.setOnConnected(() => {
    colourRamps.reapplyToTd();
    preview.refreshDemand();
  });
  tdLink.setOnStalled(() => preview.refreshDemand());

  const app = Fastify({ logger: true });
  await app.register(cors, { origin: true });
  await app.register(websocket);

  app.setErrorHandler((err, _req, reply) => {
    // Compare by name: @handoff/shared may resolve its own copy of zod.
    if (err instanceof Error && err.name === "ZodError") {
      const issues = (err as Error & { issues?: unknown }).issues;
      return reply.code(400).send({ error: "invalid request", issues });
    }
    return reply.send(err);
  });

  const webDist = path.resolve(__dirname, "../../web/dist");
  const hasWebDist = fs.existsSync(webDist);

  registerAuth(app, auth);
  tdLink.register(
    app,
    hasWebDist ? (_req, reply) => reply.sendFile("index.html") : undefined,
  );
  registerBrowserWs(app, {
    registry,
    osc,
    preview,
    configStore,
    auth,
    scheduler,
    playlistPlayer,
  });
  registerRoutes(app, {
    registry,
    osc,
    presets,
    colourRamps,
    playlists,
    playlistPlayer,
    schedules,
    configStore,
    scheduler,
  });

  if (hasWebDist) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: "/",
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api") || req.url.startsWith("/ws") || req.url.startsWith("/td")) {
        return reply.code(404).send({ error: "not found" });
      }
      return reply.sendFile("index.html");
    });
  }

  // Demo schema so the UI works without TD connected
  if (process.env.DEMO_SCHEMA !== "0") {
    registry.setSchema(
      [
        {
          id: "gradient",
          name: "Gradient",
          type: "source",
          switchIndex: 0,
          params: [
            {
              name: "Speed",
              label: "Speed",
              style: "Float",
              page: "User",
              min: 0,
              max: 5,
              userMin: 0.2,
              userMax: 2,
              value: 1,
            },
            {
              name: "Colora",
              label: "Color A",
              style: "RGB",
              page: "User",
              value: [1, 0.2, 0.1],
            },
            {
              name: "Colorb",
              label: "Color B",
              style: "RGB",
              page: "Look",
              value: [0.1, 0.3, 1],
            },
            {
              name: "Resolution",
              label: "Resolution",
              style: "Menu",
              page: "Config",
              menuNames: ["720p", "1080p", "4k"],
              menuLabels: ["720p", "1080p", "4K"],
              value: "1080p",
            },
            {
              name: "Fps",
              label: "FPS",
              style: "Float",
              page: "Status",
              value: 60,
              readOnly: true,
            },
          ],
        },
        {
          id: "noise",
          name: "Noise",
          type: "source",
          switchIndex: 1,
          params: [
            {
              name: "Scale",
              label: "Scale",
              style: "Float",
              page: "Look",
              min: 0.1,
              max: 10,
              value: 2,
            },
            {
              name: "Seed",
              label: "Seed",
              style: "Int",
              page: "Look",
              min: 0,
              max: 1000,
              value: 42,
            },
            {
              name: "Gpu",
              label: "GPU %",
              style: "Float",
              page: "Status",
              value: 12,
              readOnly: true,
            },
          ],
        },
        {
          id: "blur",
          name: "Blur",
          type: "effect",
          params: [
            {
              name: "Amount",
              label: "Amount",
              page: "User",
              style: "Float",
              min: 0,
              max: 1,
              userMin: 0,
              userMax: 0.5,
              value: 0.2,
            },
            {
              name: "Enable",
              label: "Enable",
              page: "Look",
              style: "Toggle",
              value: 1,
            },
          ],
        },
        {
          id: "ledwall",
          name: "LED Wall",
          type: "output",
          params: [
            {
              name: "Brightness",
              label: "Brightness",
              page: "Config",
              style: "Float",
              min: 0,
              max: 1,
              value: 0.8,
            },
            {
              name: "Connected",
              label: "Connected",
              page: "Status",
              style: "Toggle",
              value: 1,
              readOnly: true,
            },
          ],
        },
      ],
      "gradient",
    );
  }

  scheduler.start();

  await app.listen({ host: config.host, port: config.port });
  console.log(`Touch Manager server on http://${config.host}:${config.port}`);
  console.log(`TD WS: ${config.tdWsPath}  Browser WS: ${config.browserWsPath}`);
  console.log(`OSC → ${config.oscHost}:${config.oscPort}`);

  const shutdown = async () => {
    scheduler.stop();
    playlistPlayer.stop();
    osc.close();
    await app.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

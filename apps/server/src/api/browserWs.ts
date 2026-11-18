import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import {
  BrowserToServerMessageSchema,
  type ParamValue,
  type PlaylistPlaybackState,
  type ScheduleState,
  type ServerToBrowserMessage,
} from "@handoff/shared";
import { config } from "../config.js";
import type { Registry } from "../registry.js";
import type { OscSender } from "../td/osc.js";
import type { PreviewRelay } from "../td/preview.js";
import type { ConfigStore } from "../services/configStore.js";
import type { Scheduler } from "../scheduler.js";
import type { PlaylistPlayer } from "../playlistPlayer.js";

export function registerBrowserWs(
  app: FastifyInstance,
  deps: {
    registry: Registry;
    osc: OscSender;
    preview: PreviewRelay;
    configStore: ConfigStore;
    scheduler: Scheduler;
    playlistPlayer: PlaylistPlayer;
  },
) {
  const { registry, osc, preview, configStore, scheduler, playlistPlayer } = deps;
  const clients = new Set<WebSocket>();

  const broadcast = (msg: ServerToBrowserMessage) => {
    const data = JSON.stringify(msg);
    for (const c of clients) {
      if (c.readyState === c.OPEN) c.send(data);
    }
  };

  registry.on("schema", () => {
    broadcast({
      type: "schema",
      plugins: registry.listPlugins(),
      activeSource: registry.activeSource,
    });
  });

  registry.on("paramChanged", (pluginId: string, name: string, value: ParamValue) => {
    broadcast({ type: "paramChanged", pluginId, name, value, ts: Date.now() });
  });

  registry.on("status", () => {
    broadcast({
      type: "status",
      plugins: registry.statusSnapshot(),
      activeSource: registry.activeSource,
      ts: Date.now(),
    });
  });

  registry.on("health", () => {
    broadcast({ type: "health", health: registry.health });
  });

  registry.on("activeSource", (source: string | null) => {
    broadcast({ type: "activeSource", source });
  });

  scheduler.on("state", (state: ScheduleState) => {
    broadcast({ type: "schedule", state });
  });

  playlistPlayer.on("state", (state: PlaylistPlaybackState) => {
    broadcast({ type: "playlist", state });
  });

  app.get(config.browserWsPath, { websocket: true }, (socket, req) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const role = url.searchParams.get("role");

    if (role === "preview") {
      const streamParam = url.searchParams.get("stream");
      const stream =
        streamParam === "visualisation" ? "visualisation" : "animation";
      preview.addClient(socket, stream);
      return;
    }

    clients.add(socket);
    socket.send(
      JSON.stringify({
        type: "schema",
        plugins: registry.listPlugins(),
        activeSource: registry.activeSource,
      } satisfies ServerToBrowserMessage),
    );
    socket.send(
      JSON.stringify({
        type: "health",
        health: registry.health,
      } satisfies ServerToBrowserMessage),
    );
    socket.send(
      JSON.stringify({
        type: "schedule",
        state: scheduler.state,
      } satisfies ServerToBrowserMessage),
    );
    socket.send(
      JSON.stringify({
        type: "playlist",
        state: playlistPlayer.getState(),
      } satisfies ServerToBrowserMessage),
    );

    socket.on("message", (raw) => {
      try {
        const msg = BrowserToServerMessageSchema.parse(JSON.parse(raw.toString()));
        if (msg.type === "setParam") {
          registry.setParam(msg.pluginId, msg.name, msg.value, true);
          osc.sendParam(msg.pluginId, msg.name, msg.value);
          const param = registry.findParam(msg.pluginId, msg.name);
          if (param?.page === "Config") {
            configStore.save(msg.pluginId, msg.name, msg.value);
          }
        } else if (msg.type === "setActiveSource") {
          const idx = registry.switchIndexFor(msg.source);
          if (idx != null) {
            osc.setActiveSourceIndex(idx);
            registry.setActiveSource(msg.source);
          } else {
            console.warn("[browser-ws] no switchIndex for source", msg.source);
          }
        } else if (msg.type === "pulse") {
          osc.sendPulse(msg.pluginId, msg.name);
        }
      } catch (err) {
        console.warn("[browser-ws] bad message", err);
      }
    });

    socket.on("close", () => clients.delete(socket));
    socket.on("error", (err) => {
      console.warn("[browser-ws] socket error", err.message);
    });
  });

  return { broadcast };
}

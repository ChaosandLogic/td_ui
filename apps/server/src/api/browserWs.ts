import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import {
  BrowserToServerMessageSchema,
  type ParamValue,
  type PlaylistPlaybackState,
  type Role,
  type ScheduleState,
  type ServerToBrowserMessage,
} from "@handoff/shared";
import { config } from "../config.js";
import { canUserSetParam, clampUserValue, pluginsForRole } from "../access.js";
import type { Registry } from "../registry.js";
import type { OscSender } from "../td/osc.js";
import type { PreviewRelay } from "../td/preview.js";
import type { ConfigStore } from "../services/configStore.js";
import { readCookie, SESSION_COOKIE, type AuthService } from "../services/auth.js";
import type { Scheduler } from "../scheduler.js";
import type { PlaylistPlayer } from "../playlistPlayer.js";

export function registerBrowserWs(
  app: FastifyInstance,
  deps: {
    registry: Registry;
    osc: OscSender;
    preview: PreviewRelay;
    configStore: ConfigStore;
    auth: AuthService;
    scheduler: Scheduler;
    playlistPlayer: PlaylistPlayer;
  },
) {
  const { registry, osc, preview, configStore, auth, scheduler, playlistPlayer } = deps;
  // Session token per socket; the role is rechecked so logout takes effect at once.
  const clients = new Map<WebSocket, string | null>();
  const roleOf = (socket: WebSocket): Role => auth.roleForToken(clients.get(socket) ?? null);

  const send = (socket: WebSocket, msg: ServerToBrowserMessage) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
  };

  /** `forRole` returns the message for that role, or null to skip those clients. */
  const broadcast = (forRole: (role: Role) => ServerToBrowserMessage | null) => {
    const cache = new Map<Role, string | null>();
    for (const socket of clients.keys()) {
      if (socket.readyState !== socket.OPEN) continue;
      const role = roleOf(socket);
      if (!cache.has(role)) {
        const msg = forRole(role);
        cache.set(role, msg ? JSON.stringify(msg) : null);
      }
      const data = cache.get(role);
      if (data) socket.send(data);
    }
  };
  const toAll = (msg: ServerToBrowserMessage) => broadcast(() => msg);
  const toAdmins = (msg: ServerToBrowserMessage) =>
    broadcast((role) => (role === "admin" ? msg : null));

  const schemaFor = (role: Role): ServerToBrowserMessage => ({
    type: "schema",
    plugins: pluginsForRole(registry.listPlugins(), role),
    activeSource: registry.activeSource,
  });

  registry.on("schema", () => broadcast(schemaFor));

  registry.on("paramChanged", (pluginId: string, name: string, value: ParamValue) => {
    const msg: ServerToBrowserMessage = {
      type: "paramChanged",
      pluginId,
      name,
      value,
      ts: Date.now(),
    };
    const isUserParam = registry.findParam(pluginId, name)?.page === "User";
    broadcast((role) => (role === "admin" || isUserParam ? msg : null));
  });

  registry.on("status", () => {
    toAdmins({
      type: "status",
      plugins: registry.statusSnapshot(),
      activeSource: registry.activeSource,
      ts: Date.now(),
    });
  });

  registry.on("health", () => {
    toAll({ type: "health", health: registry.health });
  });

  registry.on("activeSource", (source: string | null) => {
    toAll({ type: "activeSource", source });
  });

  scheduler.on("state", (state: ScheduleState) => {
    toAll({ type: "schedule", state });
  });

  scheduler.on("archivedOneOffs", (names: string[]) => {
    toAll({ type: "scheduleArchived", names });
  });

  playlistPlayer.on("state", (state: PlaylistPlaybackState) => {
    toAll({ type: "playlist", state });
  });

  app.get(config.browserWsPath, { websocket: true }, (socket, req) => {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.searchParams.get("role") === "preview") {
      const streamParam = url.searchParams.get("stream");
      const stream =
        streamParam === "visualisation" ? "visualisation" : "animation";
      preview.addClient(socket, stream);
      return;
    }

    clients.set(socket, readCookie(req.headers.cookie, SESSION_COOKIE));
    const role = roleOf(socket);
    send(socket, schemaFor(role));
    send(socket, { type: "health", health: registry.health });
    send(socket, { type: "schedule", state: scheduler.state });
    send(socket, { type: "playlist", state: playlistPlayer.getState() });

    socket.on("message", (raw) => {
      try {
        const msg = BrowserToServerMessageSchema.parse(JSON.parse(raw.toString()));
        const role = roleOf(socket);
        if (msg.type === "setParam") {
          const param = registry.findParam(msg.pluginId, msg.name);
          let value: ParamValue | undefined = msg.value;
          if (role !== "admin") {
            value = canUserSetParam(param) ? clampUserValue(param, msg.value) : undefined;
            if (value === undefined) {
              console.warn("[browser-ws] end user cannot set", msg.pluginId, msg.name);
              return;
            }
          }
          registry.setParam(msg.pluginId, msg.name, value, true);
          osc.sendParam(msg.pluginId, msg.name, value);
          if (param?.page === "Config") {
            configStore.save(msg.pluginId, msg.name, value);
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
          if (role !== "admin" && !canUserSetParam(registry.findParam(msg.pluginId, msg.name))) {
            console.warn("[browser-ws] end user cannot pulse", msg.pluginId, msg.name);
            return;
          }
          osc.sendPulse(msg.pluginId, msg.name);
        }
      } catch (err) {
        // Log a string. Node 25's util.inspect throws while printing a ZodError,
        // and that throw escapes this catch and kills the process.
        const detail = err instanceof Error ? err.message : "invalid message";
        console.warn("[browser-ws] bad message", detail);
      }
    });

    socket.on("close", () => clients.delete(socket));
    socket.on("error", (err) => {
      console.warn("[browser-ws] socket error", err.message);
    });
  });

  return { broadcast };
}

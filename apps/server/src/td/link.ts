import type { FastifyInstance, RouteHandlerMethod } from "fastify";
import type { WebSocket } from "ws";
import {
  TdToServerMessageSchema,
  type ColourRampState,
  type TdToServerMessage,
} from "@handoff/shared";
import { config } from "../config.js";
import type { Registry } from "../registry.js";
import type { OscSender } from "./osc.js";
import type { PreviewRelay } from "./preview.js";
import type { ConfigStore } from "../services/configStore.js";

/** TD sends a heartbeat every second while it believes it is connected. */
const STALL_MS = 4000;
const KICK_INTERVAL_MS = 10_000;

export class TdLink {
  private socket: WebSocket | null = null;
  private onConnected: (() => void) | null = null;
  private onStalled: (() => void) | null = null;
  private lastMessageAt = 0;
  private lastKickAt = 0;
  private watchdog: NodeJS.Timeout | null = null;

  constructor(
    private registry: Registry,
    private osc: OscSender,
    private preview: PreviewRelay,
    private configStore: ConfigStore,
  ) {}

  /** Called after the TD socket opens (and after hello is sent). */
  setOnConnected(handler: () => void) {
    this.onConnected = handler;
  }

  /** Called when TD's socket is open but has gone quiet (e.g. bridge extension re-init). */
  setOnStalled(handler: () => void) {
    this.onStalled = handler;
  }

  private startWatchdog() {
    if (this.watchdog) return;
    this.watchdog = setInterval(() => {
      if (!this.connected) return;
      const now = Date.now();
      if (now - this.lastMessageAt < STALL_MS) return;
      if (now - this.lastKickAt < KICK_INTERVAL_MS) return;
      this.lastKickAt = now;
      console.warn(
        `[td] no messages for ${Math.round((now - this.lastMessageAt) / 1000)}s — re-sending hello and preview demand`,
      );
      this.sendJson({ type: "hello", ts: now });
      this.onStalled?.();
    }, 1000);
    this.watchdog.unref();
  }

  /** `httpHandler` serves plain (non-upgrade) GET / — otherwise the TD route 404s the web UI root. */
  register(app: FastifyInstance, httpHandler?: RouteHandlerMethod) {
    const handler = (socket: WebSocket) => {
      this.attach(socket);
    };
    // Explicit path used by docs / custom clients
    app.get(config.tdWsPath, { websocket: true }, handler);
    // TouchDesigner WebSocket DAT connects to ws://host:port/ (no path)
    if (config.tdWsPath !== "/") {
      app.route({
        method: "GET",
        url: "/",
        handler:
          httpHandler ??
          ((_req, reply) => reply.code(404).send({ error: "not found" })),
        wsHandler: handler,
      });
    }
  }

  private attach(socket: WebSocket) {
    if (this.socket && this.socket.readyState === this.socket.OPEN) {
      this.socket.close(1000, "replaced");
    }
    this.socket = socket;
    this.lastMessageAt = Date.now();
    this.registry.setTdConnected(true);
    this.registry.setOscReady(this.osc.ready);
    this.startWatchdog();
    console.info("[td] connected");

    socket.on("message", (raw, isBinary) => {
      this.lastMessageAt = Date.now();
      if (isBinary) {
        const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as ArrayBuffer);
        const stream =
          buf.length > 0 && buf[0] !== 0xff
            ? buf[0] === 1
              ? "visualisation"
              : "animation"
            : "animation";
        this.preview.relayFrame(buf);
        this.registry.notePreviewFrame(stream);
        return;
      }
      const text = raw.toString();
      try {
        const parsed = TdToServerMessageSchema.parse(JSON.parse(text));
        this.handleMessage(parsed);
      } catch (err) {
        // Log a string. Node 25's util.inspect throws while printing a ZodError
        // and that throw kills the process.
        const detail = err instanceof Error ? err.message : "invalid message";
        console.warn("[td] invalid message", detail);
      }
    });

    socket.on("close", (code, reason) => {
      console.info(`[td] disconnected (code ${code}${reason.length ? `, ${reason}` : ""})`);
      if (this.socket === socket) {
        this.socket = null;
        this.registry.setTdConnected(false);
      }
    });

    socket.on("error", (err) => {
      console.warn("[td] socket error", err.message);
    });

    // Ask bridge to resend schema, then reapply live colour ramp
    this.sendJson({ type: "hello", ts: Date.now() });
    this.onConnected?.();
  }

  private handleMessage(msg: TdToServerMessage) {
    switch (msg.type) {
      case "schema":
        this.registry.setSchema(msg.plugins, msg.activeSource ?? null);
        void this.configStore.reapplyConfig(this.osc, this.registry);
        break;
      case "paramChanged":
        this.registry.setParam(msg.pluginId, msg.name, msg.value, true);
        break;
      case "status":
        this.registry.applyStatus(msg.plugins, msg.activeSource);
        break;
      case "heartbeat":
        this.registry.heartbeat();
        break;
      case "activeSource":
        this.registry.setActiveSource(msg.source);
        break;
    }
  }

  sendJson(payload: unknown) {
    if (!this.socket || this.socket.readyState !== this.socket.OPEN) return;
    this.socket.send(JSON.stringify(payload));
  }

  sendRampState(state: ColourRampState) {
    this.sendJson({
      type: "setRampKeys",
      keys: state.keys,
      operand: state.operand,
      speed: state.speed,
    });
  }

  /** Ask TD which preview JPEG to encode (WS fallback alongside OSC). */
  sendPreviewStream(stream: "animation" | "visualisation" | null) {
    this.sendJson({
      type: "setPreviewStream",
      stream: stream === null ? "off" : stream,
    });
  }

  get connected() {
    return !!this.socket && this.socket.readyState === this.socket.OPEN;
  }
}

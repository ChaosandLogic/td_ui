import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import {
  TdToServerMessageSchema,
  type TdToServerMessage,
} from "@handoff/shared";
import { config } from "../config.js";
import type { Registry } from "../registry.js";
import type { OscSender } from "./osc.js";
import type { PreviewRelay } from "./preview.js";
import type { ConfigStore } from "../services/configStore.js";

export class TdLink {
  private socket: WebSocket | null = null;

  constructor(
    private registry: Registry,
    private osc: OscSender,
    private preview: PreviewRelay,
    private configStore: ConfigStore,
  ) {}

  register(app: FastifyInstance) {
    const handler = (socket: WebSocket) => {
      this.attach(socket);
    };
    // Explicit path used by docs / custom clients
    app.get(config.tdWsPath, { websocket: true }, handler);
    // TouchDesigner WebSocket DAT connects to ws://host:port/ (no path)
    if (config.tdWsPath !== "/") {
      app.get("/", { websocket: true }, handler);
    }
  }

  private attach(socket: WebSocket) {
    if (this.socket && this.socket.readyState === this.socket.OPEN) {
      this.socket.close(1000, "replaced");
    }
    this.socket = socket;
    this.registry.setTdConnected(true);
    this.registry.setOscReady(this.osc.ready);

    socket.on("message", (raw, isBinary) => {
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
        console.warn("[td] invalid message", err);
      }
    });

    socket.on("close", () => {
      if (this.socket === socket) {
        this.socket = null;
        this.registry.setTdConnected(false);
      }
    });

    socket.on("error", (err) => {
      console.warn("[td] socket error", err.message);
    });

    // Ask bridge to resend schema
    this.sendJson({ type: "hello", ts: Date.now() });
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

  get connected() {
    return !!this.socket && this.socket.readyState === this.socket.OPEN;
  }
}

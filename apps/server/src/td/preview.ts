import type { WebSocket } from "ws";

export type PreviewStream = "animation" | "visualisation";

const STREAM_IDS: Record<number, PreviewStream> = {
  0: "animation",
  1: "visualisation",
};

const MAX_BUFFERED_BYTES = 1024 * 1024;
const PING_INTERVAL_MS = 15_000;

/** Relays tagged JPEG frames from TD to browser clients by preview stream. */
export class PreviewRelay {
  private clients = new Map<PreviewStream, Set<WebSocket>>();
  private onDemand: ((stream: PreviewStream | null) => void) | null = null;
  /** Most recently subscribed stream — wins when both briefly coexist during UI remount. */
  private lastSubscribed: PreviewStream | null = null;
  /** Sockets that answered the last ping; half-open ones are terminated. */
  private alive = new WeakSet<WebSocket>();

  constructor() {
    setInterval(() => {
      for (const set of this.clients.values()) {
        for (const client of set) {
          if (!this.alive.has(client)) {
            client.terminate();
            continue;
          }
          this.alive.delete(client);
          try {
            client.ping();
          } catch {
            client.terminate();
          }
        }
      }
    }, PING_INTERVAL_MS).unref();
  }

  /** Called whenever the set of subscribed preview streams changes. */
  setDemandHandler(handler: (stream: PreviewStream | null) => void) {
    this.onDemand = handler;
  }

  desiredStream(): PreviewStream | null {
    const hasA = (this.clients.get("animation")?.size ?? 0) > 0;
    const hasV = (this.clients.get("visualisation")?.size ?? 0) > 0;
    if (hasA && !hasV) return "animation";
    if (hasV && !hasA) return "visualisation";
    if (hasA && hasV) return this.lastSubscribed ?? "animation";
    return null;
  }

  private notifyDemand() {
    this.onDemand?.(this.desiredStream());
  }

  /** Re-push current demand (e.g. after TD reconnects). */
  refreshDemand() {
    this.notifyDemand();
  }

  addClient(socket: WebSocket, stream: PreviewStream = "animation") {
    let set = this.clients.get(stream);
    if (!set) {
      set = new Set();
      this.clients.set(stream, set);
    }
    set.add(socket);
    this.alive.add(socket);
    socket.on("pong", () => this.alive.add(socket));
    this.lastSubscribed = stream;
    this.notifyDemand();
    socket.on("close", () => {
      set!.delete(socket);
      this.notifyDemand();
    });
    socket.on("error", (err) => {
      console.warn("[preview] socket error", err.message);
    });
  }

  /**
   * Accept either:
   * - legacy raw JPEG (starts with 0xFF) → animation
   * - tagged: [u8 streamId][jpeg…] where 0=animation, 1=visualisation
   */
  relayFrame(frame: Buffer) {
    if (frame.length < 2) return;
    let stream: PreviewStream = "animation";
    let jpeg = frame;
    if (frame[0] !== 0xff) {
      const id = frame[0];
      const named = STREAM_IDS[id];
      if (!named) return;
      stream = named;
      jpeg = frame.subarray(1);
    }
    if (jpeg.length < 2 || jpeg[0] !== 0xff) return;

    const set = this.clients.get(stream);
    if (!set) return;
    for (const client of set) {
      // Drop frames for clients that can't keep up instead of queueing them.
      if (client.bufferedAmount > MAX_BUFFERED_BYTES) continue;
      if (client.readyState === client.OPEN) {
        try {
          client.send(jpeg);
        } catch {
          set.delete(client);
        }
      }
    }
  }
}

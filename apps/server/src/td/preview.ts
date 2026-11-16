import type { WebSocket } from "ws";

/** Relays binary JPEG frames from TD to browser clients subscribed to preview. */
export class PreviewRelay {
  private clients = new Set<WebSocket>();

  addClient(socket: WebSocket) {
    this.clients.add(socket);
    socket.on("close", () => this.clients.delete(socket));
  }

  relayFrame(frame: Buffer) {
    for (const client of this.clients) {
      if (client.readyState === client.OPEN) {
        try {
          client.send(frame);
        } catch {
          this.clients.delete(client);
        }
      }
    }
  }
}

import { Client } from "node-osc";
import type { ParamValue } from "@handoff/shared";
import { config } from "../config.js";

function flattenValue(value: ParamValue): Array<number | string> {
  if (value === null || value === undefined) return [0];
  if (typeof value === "boolean") return [value ? 1 : 0];
  if (typeof value === "number" || typeof value === "string") return [value];
  if (Array.isArray(value)) {
    return value.map((v) => (typeof v === "boolean" ? (v ? 1 : 0) : v));
  }
  return [String(value)];
}

export class OscSender {
  private client: Client | null = null;
  ready = false;

  connect() {
    this.client = new Client(config.oscHost, config.oscPort);
    this.ready = true;
  }

  close() {
    this.client?.close();
    this.client = null;
    this.ready = false;
  }

  sendParam(pluginId: string, name: string, value: ParamValue) {
    if (!this.client) return;
    const address = `/ho/${pluginId}/${name}`;
    const args = flattenValue(value);
    this.client.send(address, ...args);
  }

  sendPulse(pluginId: string, name: string) {
    if (!this.client) return;
    const address = `/ho/${pluginId}/${name}`;
    this.client.send(address, 1);
    setTimeout(() => this.client?.send(address, 0), 50);
  }

  setActiveSource(source: string) {
    if (!this.client) return;
    this.client.send("/ho/active/source", source);
  }
}

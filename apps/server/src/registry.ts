import {
  isGlobalParam,
  isLookPage,
  type ConnectionHealth,
  type ParamDef,
  type ParamValue,
  type Plugin,
  type PluginStatus,
} from "@handoff/shared";
import { EventEmitter } from "node:events";

export type RegistryEvents = {
  schema: [];
  paramChanged: [pluginId: string, name: string, value: ParamValue];
  status: [];
  health: [];
  activeSource: [source: string | null];
};

export class Registry extends EventEmitter {
  plugins = new Map<string, Plugin>();
  activeSource: string | null = null;
  health: ConnectionHealth = {
    tdConnected: false,
    oscReady: false,
    lastTdHeartbeat: null,
    previewFps: 0,
    previewLastFrameAt: null,
    animationFps: 0,
    visualisationFps: 0,
  };

  private previewTimestamps: number[] = [];
  private animationTimestamps: number[] = [];
  private visualisationTimestamps: number[] = [];

  setSchema(plugins: Plugin[], activeSource?: string | null) {
    this.plugins.clear();
    for (const p of plugins) {
      this.plugins.set(p.id, structuredClone(p));
    }
    if (activeSource !== undefined) {
      this.activeSource = activeSource;
    }
    this.emit("schema");
  }

  listPlugins(): Plugin[] {
    return Array.from(this.plugins.values());
  }

  getPlugin(id: string): Plugin | undefined {
    return this.plugins.get(id);
  }

  setParam(pluginId: string, name: string, value: ParamValue, emit = true) {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) return false;
    const param = plugin.params.find((p) => p.name === name);
    if (!param) return false;
    param.value = value;
    if (emit) this.emit("paramChanged", pluginId, name, value);
    return true;
  }

  getLookParams(): Array<{ pluginId: string; name: string; value: ParamValue }> {
    const out: Array<{ pluginId: string; name: string; value: ParamValue }> = [];
    for (const plugin of this.plugins.values()) {
      for (const p of plugin.params) {
        if (isLookPage(p.page) && !isGlobalParam(p.name)) {
          out.push({ pluginId: plugin.id, name: p.name, value: p.value });
        }
      }
    }
    return out;
  }

  getConfigParams(): Array<{ pluginId: string; name: string; value: ParamValue }> {
    const out: Array<{ pluginId: string; name: string; value: ParamValue }> = [];
    for (const plugin of this.plugins.values()) {
      for (const p of plugin.params) {
        if (p.page === "Config") {
          out.push({ pluginId: plugin.id, name: p.name, value: p.value });
        }
      }
    }
    return out;
  }

  applyStatus(plugins: PluginStatus[], activeSource?: string | null) {
    for (const ps of plugins) {
      const plugin = this.plugins.get(ps.pluginId);
      if (!plugin) continue;
      for (const [name, value] of Object.entries(ps.values)) {
        const param = plugin.params.find((p) => p.name === name);
        if (param) param.value = value;
      }
      if (ps.tables !== undefined) {
        plugin.tables = structuredClone(ps.tables);
      }
    }
    if (activeSource !== undefined) {
      this.activeSource = activeSource;
    }
    this.emit("status");
  }

  setActiveSource(source: string | null) {
    this.activeSource = source;
    this.emit("activeSource", source);
  }

  /** Resolve a source plugin id to its Switch TOP index from the last schema. */
  switchIndexFor(pluginId: string): number | null {
    const plugin = this.plugins.get(pluginId);
    if (!plugin || plugin.switchIndex == null) return null;
    return plugin.switchIndex;
  }

  pluginIdForSwitchIndex(index: number): string | null {
    for (const plugin of this.plugins.values()) {
      if (plugin.switchIndex === index) return plugin.id;
    }
    return null;
  }

  setTdConnected(connected: boolean) {
    this.health.tdConnected = connected;
    if (connected) this.health.lastTdHeartbeat = Date.now();
    this.emit("health");
  }

  setOscReady(ready: boolean) {
    this.health.oscReady = ready;
    this.emit("health");
  }

  heartbeat() {
    this.health.lastTdHeartbeat = Date.now();
    this.health.tdConnected = true;
    this.emit("health");
  }

  notePreviewFrame(stream: "animation" | "visualisation" = "animation") {
    const now = Date.now();
    this.health.previewLastFrameAt = now;
    const bucket =
      stream === "visualisation"
        ? this.visualisationTimestamps
        : this.animationTimestamps;
    bucket.push(now);
    const recent = bucket.filter((t) => now - t < 2000);
    if (stream === "visualisation") {
      this.visualisationTimestamps = recent;
      this.health.visualisationFps =
        recent.length > 1 ? Math.round((recent.length / 2) * 10) / 10 : 0;
    } else {
      this.animationTimestamps = recent;
      this.health.animationFps =
        recent.length > 1 ? Math.round((recent.length / 2) * 10) / 10 : 0;
      // Legacy aggregate field tracks animation FPS.
      this.health.previewFps = this.health.animationFps;
      this.previewTimestamps = recent;
    }
  }

  statusSnapshot(): PluginStatus[] {
    return this.listPlugins().map((p) => ({
      pluginId: p.id,
      values: Object.fromEntries(
        p.params.filter((x) => x.page === "Status").map((x) => [x.name, x.value]),
      ),
      ...(p.tables?.length ? { tables: structuredClone(p.tables) } : {}),
    }));
  }

  findParam(pluginId: string, name: string): ParamDef | undefined {
    return this.plugins.get(pluginId)?.params.find((p) => p.name === name);
  }
}

import type { FastifyInstance } from "fastify";
import {
  CreatePresetSchema,
  CreateScheduleSchema,
  PatchParamsSchema,
  UpdatePresetSchema,
  UpdateScheduleSchema,
} from "@handoff/shared";
import type { Registry } from "../registry.js";
import type { OscSender } from "../td/osc.js";
import type { PresetService } from "../services/presets.js";
import type { ScheduleService } from "../services/schedules.js";
import type { ConfigStore } from "../services/configStore.js";
import type { Scheduler } from "../scheduler.js";

export function registerRoutes(
  app: FastifyInstance,
  deps: {
    registry: Registry;
    osc: OscSender;
    presets: PresetService;
    schedules: ScheduleService;
    configStore: ConfigStore;
    scheduler: Scheduler;
  },
) {
  const { registry, osc, presets, schedules, configStore, scheduler } = deps;

  app.get("/api/health", async () => ({ ok: true }));

  app.get("/api/plugins", async () => ({
    plugins: registry.listPlugins(),
    activeSource: registry.activeSource,
  }));

  app.get("/api/plugins/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const plugin = registry.getPlugin(id);
    if (!plugin) return reply.code(404).send({ error: "not found" });
    return plugin;
  });

  app.patch("/api/plugins/:id/params", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = PatchParamsSchema.parse(req.body);
    const plugin = registry.getPlugin(id);
    if (!plugin) return reply.code(404).send({ error: "not found" });
    for (const p of body.params) {
      registry.setParam(id, p.name, p.value, true);
      osc.sendParam(id, p.name, p.value);
      const def = registry.findParam(id, p.name);
      if (def?.page === "Config") configStore.save(id, p.name, p.value);
    }
    return { ok: true };
  });

  app.post("/api/active-source", async (req, reply) => {
    const { source } = req.body as { source: string };
    const idx = registry.switchIndexFor(source);
    if (idx == null) {
      return reply.code(400).send({ error: "source has no switchIndex" });
    }
    osc.setActiveSourceIndex(idx);
    registry.setActiveSource(source);
    return { ok: true, source, switchIndex: idx };
  });

  app.get("/api/status", async () => ({
    health: registry.health,
    plugins: registry.statusSnapshot(),
    activeSource: registry.activeSource,
    schedule: scheduler.state,
  }));

  // Presets
  app.get("/api/presets", async () => ({ presets: presets.list() }));

  app.post("/api/presets", async (req) => {
    const body = CreatePresetSchema.parse(req.body);
    return presets.create(body);
  });

  app.get("/api/presets/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const p = presets.get(id);
    if (!p) return reply.code(404).send({ error: "not found" });
    return p;
  });

  app.patch("/api/presets/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = UpdatePresetSchema.parse(req.body);
    const p = presets.update(id, body);
    if (!p) return reply.code(404).send({ error: "not found" });
    return p;
  });

  app.delete("/api/presets/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!presets.delete(id)) return reply.code(404).send({ error: "not found" });
    return { ok: true };
  });

  app.post("/api/presets/:id/recall", async (req, reply) => {
    const { id } = req.params as { id: string };
    const p = presets.recall(id);
    if (!p) return reply.code(404).send({ error: "not found" });
    scheduler.noteManualRecall(id);
    return p;
  });

  // Schedules
  app.get("/api/schedules", async () => ({
    rules: schedules.list(),
    state: scheduler.state,
  }));

  app.post("/api/schedules", async (req) => {
    const body = CreateScheduleSchema.parse(req.body);
    const rule = schedules.create(body);
    scheduler.evaluate();
    return rule;
  });

  app.patch("/api/schedules/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = UpdateScheduleSchema.parse(req.body);
    const rule = schedules.update(id, body);
    if (!rule) return reply.code(404).send({ error: "not found" });
    scheduler.evaluate();
    return rule;
  });

  app.delete("/api/schedules/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!schedules.delete(id)) return reply.code(404).send({ error: "not found" });
    scheduler.evaluate();
    return { ok: true };
  });

  app.post("/api/schedules/fallback", async (req) => {
    const { presetId } = req.body as { presetId: string | null };
    scheduler.setFallbackPreset(presetId);
    return { ok: true, state: scheduler.state };
  });

  app.post("/api/schedules/override/clear", async () => {
    scheduler.clearOverride();
    return { ok: true, state: scheduler.state };
  });
}

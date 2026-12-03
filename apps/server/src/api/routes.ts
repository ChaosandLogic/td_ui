import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CreateColourRampSchema,
  CreatePlaylistSchema,
  CreatePresetSchema,
  CreateScheduleSchema,
  PatchParamsSchema,
  SetColourRampSchema,
  UpdateColourRampSchema,
  UpdatePlaylistSchema,
  UpdatePresetSchema,
  UpdateScheduleSchema,
  type ColourRampKey,
  type ColourRampOperand,
  type ParamValue,
  type Preset,
  type Role,
} from "@handoff/shared";
import {
  canUserSetParam,
  clampUserValue,
  pluginsForRole,
  userCanSeePreset,
  userOwns,
  userRampKeys,
} from "../access.js";
import type { Registry } from "../registry.js";
import type { OscSender } from "../td/osc.js";
import type { PresetService } from "../services/presets.js";
import type { ColourRampService } from "../services/colourRamps.js";
import type { PlaylistService } from "../services/playlists.js";
import { resolveTarget, type ScheduleService } from "../services/schedules.js";
import type { ConfigStore } from "../services/configStore.js";
import type { Scheduler } from "../scheduler.js";
import type { PlaylistPlayer } from "../playlistPlayer.js";

const ActiveSourceBody = z.object({ source: z.string().min(1) });
const FallbackBody = z.object({ presetId: z.string().min(1).nullable() });
const BaselineBody = z.object({ playlistId: z.string().min(1).nullable() });

function creatorFor(role: Role, requested: Role | undefined): Role {
  return role === "admin" ? (requested ?? "admin") : "user";
}

/** End users see a preset's name and source, not every param value it stores. */
function publicPresetView(p: Preset) {
  return {
    id: p.id,
    name: p.name,
    activeSource: p.activeSource ?? null,
    public: p.public,
    createdBy: p.createdBy,
  };
}

export function registerRoutes(
  app: FastifyInstance,
  deps: {
    registry: Registry;
    osc: OscSender;
    presets: PresetService;
    colourRamps: ColourRampService;
    playlists: PlaylistService;
    playlistPlayer: PlaylistPlayer;
    schedules: ScheduleService;
    configStore: ConfigStore;
    scheduler: Scheduler;
  },
) {
  const {
    registry,
    osc,
    presets,
    colourRamps,
    playlists,
    playlistPlayer,
    schedules,
    configStore,
    scheduler,
  } = deps;

  app.get("/api/health", async () => ({ ok: true }));

  app.get("/api/plugins", async (req) => ({
    plugins: pluginsForRole(registry.listPlugins(), req.role),
    activeSource: registry.activeSource,
  }));

  app.get("/api/plugins/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const plugin = pluginsForRole(registry.listPlugins(), req.role).find((p) => p.id === id);
    if (!plugin) return reply.code(404).send({ error: "not found" });
    return plugin;
  });

  app.patch("/api/plugins/:id/params", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = PatchParamsSchema.parse(req.body);
    const plugin = registry.getPlugin(id);
    if (!plugin) return reply.code(404).send({ error: "not found" });
    if (req.role !== "admin") {
      const accepted: Array<{ name: string; value: ParamValue }> = [];
      for (const p of body.params) {
        const def = registry.findParam(id, p.name);
        const value = canUserSetParam(def) ? clampUserValue(def, p.value) : undefined;
        if (value === undefined) {
          return reply.code(403).send({ error: `cannot set ${p.name}` });
        }
        accepted.push({ name: p.name, value });
      }
      for (const p of accepted) {
        registry.setParam(id, p.name, p.value, true);
        osc.sendParam(id, p.name, p.value);
      }
      return { ok: true };
    }
    for (const p of body.params) {
      registry.setParam(id, p.name, p.value, true);
      osc.sendParam(id, p.name, p.value);
      const def = registry.findParam(id, p.name);
      if (def?.page === "Config") configStore.save(id, p.name, p.value);
    }
    return { ok: true };
  });

  app.post("/api/active-source", async (req, reply) => {
    const { source } = ActiveSourceBody.parse(req.body);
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
    playlist: playlistPlayer.getState(),
  }));

  // Presets
  /** A preset this request may see, or undefined (sent as 404 so ids don't leak). */
  const visiblePreset = (role: Role, id: string) => {
    const p = presets.get(id);
    return p && (role === "admin" || userCanSeePreset(p)) ? p : undefined;
  };
  const presetView = (role: Role, p: Preset) => (role === "admin" ? p : publicPresetView(p));

  app.get("/api/presets", async (req) => {
    if (req.role === "admin") return { presets: presets.list() };
    return { presets: presets.list().filter(userCanSeePreset).map(publicPresetView) };
  });

  app.post("/api/presets", async (req) => {
    const body = CreatePresetSchema.parse(req.body);
    if (req.role === "admin") return presets.create(body, body.createdBy);
    // End users can only snapshot what's live; they can't supply param values.
    return publicPresetView(presets.create({ name: body.name, fromCurrent: true }, "user"));
  });

  app.get("/api/presets/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const p = visiblePreset(req.role, id);
    if (!p) return reply.code(404).send({ error: "not found" });
    return presetView(req.role, p);
  });

  app.patch("/api/presets/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = UpdatePresetSchema.parse(req.body);
    if (req.role !== "admin") {
      const existing = presets.get(id);
      if (!existing || !userOwns(existing)) return reply.code(404).send({ error: "not found" });
      // End users may rename their own scenes or re-save them from what's showing now.
      const p = presets.update(id, { name: body.name, fromCurrent: body.fromCurrent });
      return p ? publicPresetView(p) : reply.code(404).send({ error: "not found" });
    }
    const p = presets.update(id, body);
    if (!p) return reply.code(404).send({ error: "not found" });
    return p;
  });

  app.delete("/api/presets/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const existing = presets.get(id);
    if (!existing || (req.role !== "admin" && !userOwns(existing))) {
      return reply.code(404).send({ error: "not found" });
    }
    if (scheduler.state.fallbackPresetId === id) {
      return reply.code(409).send({ error: "preset is set as the schedule fallback" });
    }
    if (schedules.list().some((r) => r.targetType === "preset" && r.presetId === id)) {
      return reply.code(409).send({ error: "preset is referenced by a schedule rule" });
    }
    const inPlaylist = playlists
      .list()
      .find((pl) => pl.items.some((item) => item.presetId === id));
    if (inPlaylist) {
      return reply
        .code(409)
        .send({ error: `preset is used in playlist “${inPlaylist.name}”` });
    }
    presets.delete(id);
    return { ok: true };
  });

  app.post("/api/presets/:id/recall", async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!visiblePreset(req.role, id)) return reply.code(404).send({ error: "not found" });
    const p = presets.recall(id);
    if (!p) return reply.code(404).send({ error: "not found" });
    scheduler.noteManualRecall(id);
    return presetView(req.role, p);
  });

  // Live colour ramp + colour preset library
  app.get("/api/colour-ramp", async () => colourRamps.getCurrent());

  app.put("/api/colour-ramp", async (req, reply) => {
    const body = SetColourRampSchema.parse(req.body);
    if (req.role === "admin") return colourRamps.setCurrent(body);
    // End users can recolour stops and choose off / add / multiply. Speed stays admin-only.
    if (body.speed !== undefined) {
      return reply.code(403).send({ error: "ramp speed cannot be changed" });
    }
    const patch: { keys?: ColourRampKey[]; operand?: ColourRampOperand } = {};
    if (body.keys) {
      const keys = userRampKeys(colourRamps.getCurrentKeys(), body.keys);
      if (!keys) {
        return reply.code(403).send({ error: "ramp stops cannot be added, removed or moved" });
      }
      patch.keys = keys;
    }
    if (body.operand !== undefined) patch.operand = body.operand;
    if (!patch.keys && patch.operand === undefined) {
      return reply.code(403).send({ error: "only ramp colours and blend mode can be changed" });
    }
    return colourRamps.setCurrent(patch);
  });

  app.get("/api/colour-ramps", async (req) => ({
    ramps:
      req.role === "admin" ? colourRamps.list() : colourRamps.list().filter((r) => r.public),
  }));

  app.post("/api/colour-ramps", async (req) => {
    const body = CreateColourRampSchema.parse(req.body);
    return colourRamps.create(body);
  });

  app.get("/api/colour-ramps/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const ramp = colourRamps.get(id);
    if (!ramp || (req.role !== "admin" && !ramp.public)) {
      return reply.code(404).send({ error: "not found" });
    }
    return ramp;
  });

  app.patch("/api/colour-ramps/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = UpdateColourRampSchema.parse(req.body);
    const ramp = colourRamps.update(id, body);
    if (!ramp) return reply.code(404).send({ error: "not found" });
    return ramp;
  });

  app.delete("/api/colour-ramps/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!colourRamps.delete(id)) return reply.code(404).send({ error: "not found" });
    return { ok: true };
  });

  app.post("/api/colour-ramps/:id/recall", async (req, reply) => {
    const { id } = req.params as { id: string };
    if (req.role !== "admin" && !colourRamps.get(id)?.public) {
      return reply.code(404).send({ error: "not found" });
    }
    const ramp = colourRamps.recall(id);
    if (!ramp) return reply.code(404).send({ error: "not found" });
    return ramp;
  });

  // Playlists — static playback route before :id
  app.get("/api/playlists/playback", async () => playlistPlayer.getState());

  /** A playlist this request may manage: admins see all, end users only end-user ones. */
  const ownedPlaylist = (role: Role, id: string) => {
    const pl = playlists.get(id);
    return pl && (role === "admin" || userOwns(pl)) ? pl : undefined;
  };
  /** End-user playlists may only contain presets end users can see. */
  const hiddenPresetIn = (role: Role, items: { presetId: string }[] | undefined) =>
    role === "admin" ? undefined : items?.find((i) => !visiblePreset(role, i.presetId));

  app.get("/api/playlists", async (req) => ({
    playlists: req.role === "admin" ? playlists.list() : playlists.list().filter(userOwns),
  }));

  app.post("/api/playlists", async (req, reply) => {
    const body = CreatePlaylistSchema.parse(req.body);
    if (hiddenPresetIn(req.role, body.items)) {
      return reply.code(400).send({ error: "playlist contains an unknown preset" });
    }
    try {
      return playlists.create(body, creatorFor(req.role, body.createdBy));
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : "bad request" });
    }
  });

  app.get("/api/playlists/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const p = ownedPlaylist(req.role, id);
    if (!p) return reply.code(404).send({ error: "not found" });
    return p;
  });

  app.patch("/api/playlists/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = UpdatePlaylistSchema.parse(req.body);
    if (!ownedPlaylist(req.role, id)) return reply.code(404).send({ error: "not found" });
    if (hiddenPresetIn(req.role, body.items)) {
      return reply.code(400).send({ error: "playlist contains an unknown preset" });
    }
    try {
      const p = playlists.update(id, body);
      if (!p) return reply.code(404).send({ error: "not found" });
      playlistPlayer.refreshIfCurrent(id);
      return p;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : "bad request" });
    }
  });

  app.delete("/api/playlists/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!ownedPlaylist(req.role, id)) return reply.code(404).send({ error: "not found" });
    if (scheduler.state.baselinePlaylistId === id) {
      return reply
        .code(409)
        .send({ error: "playlist is set as the main (baseline) playlist" });
    }
    const result = playlists.delete(id);
    if (!result.ok) {
      if (result.reason === "not_found") return reply.code(404).send({ error: "not found" });
      return reply.code(409).send({ error: "playlist is referenced by a schedule rule" });
    }
    if (playlistPlayer.isActivePlaylist(id)) {
      playlistPlayer.stop();
      scheduler.noteManualStop();
    }
    return { ok: true };
  });

  app.post("/api/playlists/:id/play", async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!ownedPlaylist(req.role, id)) return reply.code(404).send({ error: "playlist not found" });
    const result = playlistPlayer.start(id, { reason: "manual" });
    if (!result.ok) {
      const code = result.error === "playlist not found" ? 404 : 400;
      return reply.code(code).send({ error: result.error });
    }
    scheduler.noteManualPlaylist(id);
    return result.state;
  });

  app.post("/api/playlists/pause", async () => playlistPlayer.pause());
  app.post("/api/playlists/resume", async () => playlistPlayer.resume());
  app.post("/api/playlists/stop", async () => {
    const state = playlistPlayer.stop();
    scheduler.noteManualStop();
    scheduler.setManualOverride();
    return state;
  });
  app.post("/api/playlists/next", async () => playlistPlayer.next());
  app.post("/api/playlists/prev", async () => playlistPlayer.prev());

  // Schedules
  /** End-user rules may target visible presets or end-user playlists only. */
  const scheduleTargetError = (role: Role, rule: ReturnType<typeof resolveTarget>) => {
    if (role === "admin") return undefined;
    if (rule.targetType === "preset") {
      return rule.presetId && visiblePreset(role, rule.presetId) ? undefined : "preset not found";
    }
    return rule.playlistId && ownedPlaylist(role, rule.playlistId)
      ? undefined
      : "playlist not found";
  };

  app.get("/api/schedules", async (req) => ({
    rules: req.role === "admin" ? schedules.list() : schedules.list().filter(userOwns),
    state: scheduler.state,
  }));

  app.post("/api/schedules", async (req, reply) => {
    const body = CreateScheduleSchema.parse(req.body);
    const targetError = scheduleTargetError(req.role, resolveTarget(body));
    if (targetError) return reply.code(400).send({ error: targetError });
    const rule = schedules.create(body, creatorFor(req.role, body.createdBy));
    scheduler.evaluate();
    return rule;
  });

  app.patch("/api/schedules/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = UpdateScheduleSchema.parse(req.body);
    const existing = schedules.get(id);
    if (!existing || (req.role !== "admin" && !userOwns(existing))) {
      return reply.code(404).send({ error: "not found" });
    }
    const targetError = scheduleTargetError(req.role, resolveTarget(body, existing));
    if (targetError) return reply.code(400).send({ error: targetError });
    try {
      const rule = schedules.update(id, body);
      if (!rule) return reply.code(404).send({ error: "not found" });
      scheduler.evaluate();
      return rule;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : "bad request" });
    }
  });

  app.delete("/api/schedules/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const existing = schedules.get(id);
    if (!existing || (req.role !== "admin" && !userOwns(existing))) {
      return reply.code(404).send({ error: "not found" });
    }
    if (!schedules.delete(id)) return reply.code(404).send({ error: "not found" });
    scheduler.evaluate();
    return { ok: true };
  });

  app.post("/api/schedules/fallback", async (req) => {
    const { presetId } = FallbackBody.parse(req.body);
    scheduler.setFallbackPreset(presetId);
    return { ok: true, state: scheduler.state };
  });

  app.post("/api/schedules/baseline", async (req, reply) => {
    const { playlistId } = BaselineBody.parse(req.body);
    if (playlistId) {
      const pl = playlists.get(playlistId);
      if (!pl) return reply.code(404).send({ error: "playlist not found" });
      if (!pl.items.length) {
        return reply.code(400).send({ error: "playlist is empty" });
      }
    }
    scheduler.setBaselinePlaylist(playlistId);
    return { ok: true, state: scheduler.state };
  });

  app.post("/api/schedules/override/clear", async () => {
    scheduler.clearOverride();
    return { ok: true, state: scheduler.state };
  });
}

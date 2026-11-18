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
} from "@handoff/shared";
import type { Registry } from "../registry.js";
import type { OscSender } from "../td/osc.js";
import type { PresetService } from "../services/presets.js";
import type { ColourRampService } from "../services/colourRamps.js";
import type { PlaylistService } from "../services/playlists.js";
import type { ScheduleService } from "../services/schedules.js";
import type { ConfigStore } from "../services/configStore.js";
import type { Scheduler } from "../scheduler.js";
import type { PlaylistPlayer } from "../playlistPlayer.js";

const ActiveSourceBody = z.object({ source: z.string().min(1) });
const FallbackBody = z.object({ presetId: z.string().min(1).nullable() });
const BaselineBody = z.object({ playlistId: z.string().min(1).nullable() });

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
    if (!presets.get(id)) return reply.code(404).send({ error: "not found" });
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
    const p = presets.recall(id);
    if (!p) return reply.code(404).send({ error: "not found" });
    scheduler.noteManualRecall(id);
    return p;
  });

  // Live colour ramp + colour preset library
  app.get("/api/colour-ramp", async () => colourRamps.getCurrent());

  app.put("/api/colour-ramp", async (req) => {
    const body = SetColourRampSchema.parse(req.body);
    return colourRamps.setCurrent(body);
  });

  app.get("/api/colour-ramps", async () => ({
    ramps: colourRamps.list(),
  }));

  app.post("/api/colour-ramps", async (req) => {
    const body = CreateColourRampSchema.parse(req.body);
    return colourRamps.create(body);
  });

  app.get("/api/colour-ramps/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const ramp = colourRamps.get(id);
    if (!ramp) return reply.code(404).send({ error: "not found" });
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
    const ramp = colourRamps.recall(id);
    if (!ramp) return reply.code(404).send({ error: "not found" });
    return ramp;
  });

  // Playlists — static playback route before :id
  app.get("/api/playlists/playback", async () => playlistPlayer.getState());

  app.get("/api/playlists", async () => ({ playlists: playlists.list() }));

  app.post("/api/playlists", async (req, reply) => {
    const body = CreatePlaylistSchema.parse(req.body);
    try {
      return playlists.create(body);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : "bad request" });
    }
  });

  app.get("/api/playlists/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const p = playlists.get(id);
    if (!p) return reply.code(404).send({ error: "not found" });
    return p;
  });

  app.patch("/api/playlists/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = UpdatePlaylistSchema.parse(req.body);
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

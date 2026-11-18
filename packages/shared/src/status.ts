import { z } from "zod";
import { ParamValue } from "./params.js";
import { PluginTableSchema } from "./plugins.js";

export const ConnectionHealthSchema = z.object({
  tdConnected: z.boolean(),
  oscReady: z.boolean(),
  lastTdHeartbeat: z.number().nullable(),
  /** Aggregate / animation preview FPS (legacy field). */
  previewFps: z.number(),
  previewLastFrameAt: z.number().nullable(),
  animationFps: z.number().optional(),
  visualisationFps: z.number().optional(),
});
export type ConnectionHealth = z.infer<typeof ConnectionHealthSchema>;

export const PluginStatusSchema = z.object({
  pluginId: z.string(),
  values: z.record(ParamValue),
  tables: z.array(PluginTableSchema).optional(),
});
export type PluginStatus = z.infer<typeof PluginStatusSchema>;

export const SystemStatusSchema = z.object({
  health: ConnectionHealthSchema,
  plugins: z.array(PluginStatusSchema),
  activeSource: z.string().nullable(),
  schedule: z
    .object({
      activeRuleId: z.string().nullable(),
      activePresetId: z.string().nullable(),
      activePlaylistId: z.string().nullable().optional(),
      nextRuleId: z.string().nullable(),
      nextAt: z.string().nullable(),
      overrideUntil: z.string().nullable(),
      fallbackPresetId: z.string().nullable(),
      baselinePlaylistId: z.string().nullable().optional(),
    })
    .optional(),
  playlist: z
    .object({
      status: z.enum(["idle", "playing", "paused"]),
      playlistId: z.string().nullable(),
      playlistName: z.string().nullable(),
      itemIndex: z.number().int().nullable(),
      itemId: z.string().nullable(),
      presetId: z.string().nullable(),
      itemCount: z.number().int().nullable(),
      itemStartedAt: z.string().nullable(),
      endsAt: z.string().nullable(),
      remainingMs: z.number().nullable(),
    })
    .optional(),
});
export type SystemStatus = z.infer<typeof SystemStatusSchema>;

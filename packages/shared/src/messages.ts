import { z } from "zod";
import { ParamValue } from "./params.js";
import { SchemaPayloadSchema } from "./plugins.js";
import { PlaylistPlaybackStateSchema } from "./playlists.js";
import { ScheduleStateSchema } from "./schedules.js";
import { ConnectionHealthSchema, PluginStatusSchema } from "./status.js";

export const ParamChangedSchema = z.object({
  type: z.literal("paramChanged"),
  pluginId: z.string(),
  name: z.string(),
  value: ParamValue,
  ts: z.number().optional(),
});
export type ParamChanged = z.infer<typeof ParamChangedSchema>;

export const StatusPayloadSchema = z.object({
  type: z.literal("status"),
  plugins: z.array(PluginStatusSchema),
  activeSource: z.string().nullable().optional(),
  ts: z.number().optional(),
});
export type StatusPayload = z.infer<typeof StatusPayloadSchema>;

export const HeartbeatSchema = z.object({
  type: z.literal("heartbeat"),
  ts: z.number().optional(),
});
export type Heartbeat = z.infer<typeof HeartbeatSchema>;

export const ActiveSourceSchema = z.object({
  type: z.literal("activeSource"),
  source: z.string().nullable(),
  ts: z.number().optional(),
});
export type ActiveSourceMsg = z.infer<typeof ActiveSourceSchema>;

export const TdToServerMessageSchema = z.discriminatedUnion("type", [
  SchemaPayloadSchema,
  ParamChangedSchema,
  StatusPayloadSchema,
  HeartbeatSchema,
  ActiveSourceSchema,
]);
export type TdToServerMessage = z.infer<typeof TdToServerMessageSchema>;

export const ServerToBrowserMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("schema"),
    plugins: SchemaPayloadSchema.shape.plugins,
    activeSource: z.string().nullable().optional(),
  }),
  ParamChangedSchema,
  StatusPayloadSchema,
  z.object({
    type: z.literal("health"),
    health: ConnectionHealthSchema,
  }),
  z.object({
    type: z.literal("schedule"),
    state: ScheduleStateSchema,
  }),
  z.object({
    type: z.literal("scheduleArchived"),
    names: z.array(z.string()),
  }),
  z.object({
    type: z.literal("playlist"),
    state: PlaylistPlaybackStateSchema,
  }),
  z.object({
    type: z.literal("activeSource"),
    source: z.string().nullable(),
  }),
  HeartbeatSchema,
]);
export type ServerToBrowserMessage = z.infer<typeof ServerToBrowserMessageSchema>;

export const BrowserToServerMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("setParam"),
    pluginId: z.string(),
    name: z.string(),
    value: ParamValue,
  }),
  z.object({
    type: z.literal("setActiveSource"),
    source: z.string(),
  }),
  z.object({
    type: z.literal("pulse"),
    pluginId: z.string(),
    name: z.string(),
  }),
]);
export type BrowserToServerMessage = z.infer<typeof BrowserToServerMessageSchema>;

export const PatchParamsSchema = z.object({
  params: z.array(
    z.object({
      name: z.string(),
      value: ParamValue,
    }),
  ),
});
export type PatchParams = z.infer<typeof PatchParamsSchema>;

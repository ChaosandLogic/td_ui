import { z } from "zod";
import { ParamDefSchema } from "./params.js";

/** `colour` is the single colourRamp COMP; its Look params render in the Colour ramp panel. */
export const PluginType = z.enum(["source", "effect", "system", "output", "colour"]);
export type PluginType = z.infer<typeof PluginType>;

/** Read-only table attached to a plugin (e.g. Ddpout_routing). */
export const PluginTableSchema = z.object({
  id: z.string(),
  label: z.string(),
  columns: z.array(z.string()),
  rows: z.array(z.array(z.string())),
});
export type PluginTable = z.infer<typeof PluginTableSchema>;

export const PluginSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: PluginType,
  path: z.string().optional(),
  /** Index on switch1 when this source is wired into the Switch TOP. */
  switchIndex: z.number().int().nonnegative().nullable().optional(),
  params: z.array(ParamDefSchema),
  tables: z.array(PluginTableSchema).optional(),
});
export type Plugin = z.infer<typeof PluginSchema>;

export const SchemaPayloadSchema = z.object({
  type: z.literal("schema"),
  plugins: z.array(PluginSchema),
  /** Active source plugin COMP id (not the Switch TOP name). */
  activeSource: z.string().nullable().optional(),
  /** Active Switch TOP index. */
  activeSourceIndex: z.number().int().nonnegative().nullable().optional(),
  ts: z.number().optional(),
});
export type SchemaPayload = z.infer<typeof SchemaPayloadSchema>;

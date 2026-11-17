import { z } from "zod";
import { ParamDefSchema } from "./params.js";

export const PluginType = z.enum(["source", "effect", "system", "output"]);
export type PluginType = z.infer<typeof PluginType>;

export const PluginSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: PluginType,
  path: z.string().optional(),
  /** Index on switch1 when this source is wired into the Switch TOP. */
  switchIndex: z.number().int().nonnegative().nullable().optional(),
  params: z.array(ParamDefSchema),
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

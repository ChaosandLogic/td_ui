import { z } from "zod";
import { ParamDefSchema } from "./params.js";

export const PluginType = z.enum(["source", "effect", "system", "output"]);
export type PluginType = z.infer<typeof PluginType>;

export const PluginSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: PluginType,
  path: z.string().optional(),
  params: z.array(ParamDefSchema),
});
export type Plugin = z.infer<typeof PluginSchema>;

export const SchemaPayloadSchema = z.object({
  type: z.literal("schema"),
  plugins: z.array(PluginSchema),
  activeSource: z.string().nullable().optional(),
  ts: z.number().optional(),
});
export type SchemaPayload = z.infer<typeof SchemaPayloadSchema>;

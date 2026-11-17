import { z } from "zod";
import { ParamValue } from "./params.js";
import {
  ColourRampKeysSchema,
  ColourRampOperandSchema,
} from "./colourRamps.js";

export const PresetParamSchema = z.object({
  pluginId: z.string(),
  name: z.string(),
  value: ParamValue,
});
export type PresetParam = z.infer<typeof PresetParamSchema>;

export const PresetSchema = z.object({
  id: z.string(),
  name: z.string(),
  activeSource: z.string().nullable().optional(),
  params: z.array(PresetParamSchema),
  rampKeys: ColourRampKeysSchema.nullable().optional(),
  rampOperand: ColourRampOperandSchema.nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Preset = z.infer<typeof PresetSchema>;

export const CreatePresetSchema = z.object({
  name: z.string().min(1),
  activeSource: z.string().nullable().optional(),
  params: z.array(PresetParamSchema).optional(),
  rampKeys: ColourRampKeysSchema.nullable().optional(),
  rampOperand: ColourRampOperandSchema.nullable().optional(),
  fromCurrent: z.boolean().optional(),
});
export type CreatePreset = z.infer<typeof CreatePresetSchema>;

export const UpdatePresetSchema = z.object({
  name: z.string().min(1).optional(),
  activeSource: z.string().nullable().optional(),
  params: z.array(PresetParamSchema).optional(),
  rampKeys: ColourRampKeysSchema.nullable().optional(),
  rampOperand: ColourRampOperandSchema.nullable().optional(),
});
export type UpdatePreset = z.infer<typeof UpdatePresetSchema>;

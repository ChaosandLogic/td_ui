import { z } from "zod";
import { Role } from "./auth.js";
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
  /** Shown to end users as a scene. */
  public: z.boolean().default(false),
  /** End-user presets are visible to and editable by every end user. */
  createdBy: Role.default("admin"),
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
  public: z.boolean().optional(),
  fromCurrent: z.boolean().optional(),
  /** Honoured for admins only; end users always create end-user items. */
  createdBy: Role.optional(),
});
export type CreatePreset = z.infer<typeof CreatePresetSchema>;

export const UpdatePresetSchema = z.object({
  name: z.string().min(1).optional(),
  activeSource: z.string().nullable().optional(),
  params: z.array(PresetParamSchema).optional(),
  rampKeys: ColourRampKeysSchema.nullable().optional(),
  rampOperand: ColourRampOperandSchema.nullable().optional(),
  public: z.boolean().optional(),
  /** Overwrite the preset with the live look (params, source, colour ramp). */
  fromCurrent: z.boolean().optional(),
});
export type UpdatePreset = z.infer<typeof UpdatePresetSchema>;

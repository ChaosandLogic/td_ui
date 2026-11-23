import { z } from "zod";

export const ColourRampKeySchema = z.object({
  pos: z.number().min(0).max(1),
  r: z.number(),
  g: z.number(),
  b: z.number(),
  a: z.number().default(1),
});
export type ColourRampKey = z.infer<typeof ColourRampKeySchema>;

export const ColourRampKeysSchema = z.array(ColourRampKeySchema).min(2);
export type ColourRampKeys = z.infer<typeof ColourRampKeysSchema>;

export const ColourRampOperandSchema = z.enum(["off", "add", "multiply"]);
export type ColourRampOperand = z.infer<typeof ColourRampOperandSchema>;

export const COLOUR_RAMP_SPEED_MIN = -2;
export const COLOUR_RAMP_SPEED_MAX = 2;

/** Ramp phase speed in cycles per second; negative scrolls the other way. */
export const ColourRampSpeedSchema = z
  .number()
  .min(COLOUR_RAMP_SPEED_MIN)
  .max(COLOUR_RAMP_SPEED_MAX);

export const ColourRampStateSchema = z.object({
  keys: ColourRampKeysSchema,
  operand: ColourRampOperandSchema.default("add"),
  speed: ColourRampSpeedSchema.default(0),
});
export type ColourRampState = z.infer<typeof ColourRampStateSchema>;

export const ColourRampSchema = z.object({
  id: z.string(),
  name: z.string(),
  keys: ColourRampKeysSchema,
  operand: ColourRampOperandSchema.default("add"),
  speed: ColourRampSpeedSchema.default(0),
  /** Offered to end users as a palette. */
  public: z.boolean().default(false),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ColourRamp = z.infer<typeof ColourRampSchema>;

export const CreateColourRampSchema = z.object({
  name: z.string().min(1),
  keys: ColourRampKeysSchema.optional(),
  operand: ColourRampOperandSchema.optional(),
  speed: ColourRampSpeedSchema.optional(),
  public: z.boolean().optional(),
  fromCurrent: z.boolean().optional(),
});
export type CreateColourRamp = z.infer<typeof CreateColourRampSchema>;

export const UpdateColourRampSchema = z.object({
  name: z.string().min(1).optional(),
  keys: ColourRampKeysSchema.optional(),
  operand: ColourRampOperandSchema.optional(),
  speed: ColourRampSpeedSchema.optional(),
  public: z.boolean().optional(),
});
export type UpdateColourRamp = z.infer<typeof UpdateColourRampSchema>;

export const SetColourRampSchema = z.object({
  keys: ColourRampKeysSchema.optional(),
  operand: ColourRampOperandSchema.optional(),
  speed: ColourRampSpeedSchema.optional(),
});
export type SetColourRamp = z.infer<typeof SetColourRampSchema>;

/** @deprecated Prefer SetColourRampSchema — kept for callers that only send keys. */
export const SetColourRampKeysSchema = z.object({
  keys: ColourRampKeysSchema,
  operand: ColourRampOperandSchema.optional(),
});
export type SetColourRampKeys = z.infer<typeof SetColourRampKeysSchema>;

export const DEFAULT_COLOUR_RAMP_KEYS: ColourRampKeys = [
  { pos: 0, r: 0, g: 0, b: 0, a: 1 },
  { pos: 1, r: 1, g: 1, b: 1, a: 1 },
];

export const DEFAULT_COLOUR_RAMP_OPERAND: ColourRampOperand = "add";

export const DEFAULT_COLOUR_RAMP_SPEED = 0;

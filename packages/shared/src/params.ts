import { z } from "zod";

export const ParamPage = z.enum(["Look", "Config", "Status"]);
export type ParamPage = z.infer<typeof ParamPage>;

export const ParamStyle = z.enum([
  "Float",
  "Int",
  "Toggle",
  "Pulse",
  "Menu",
  "StrMenu",
  "RGB",
  "RGBA",
  "XY",
  "XYZ",
  "UV",
  "UVW",
  "Str",
  "File",
  "Folder",
  "CHOP",
  "COMP",
  "DAT",
  "SOP",
  "TOP",
  "MAT",
  "OP",
  "Whichtype",
  "Object",
  "PanelCOMP",
  "Python",
  "Momentary",
]);
export type ParamStyle = z.infer<typeof ParamStyle>;

export const ParamValue = z.union([
  z.number(),
  z.string(),
  z.boolean(),
  z.array(z.number()),
  z.array(z.string()),
  z.null(),
]);
export type ParamValue = z.infer<typeof ParamValue>;

export const ParamDefSchema = z.object({
  name: z.string(),
  label: z.string(),
  style: ParamStyle.or(z.string()),
  page: ParamPage,
  min: z.number().optional(),
  max: z.number().optional(),
  clampMin: z.boolean().optional(),
  clampMax: z.boolean().optional(),
  default: ParamValue.optional(),
  menuNames: z.array(z.string()).optional(),
  menuLabels: z.array(z.string()).optional(),
  size: z.number().int().positive().optional(),
  value: ParamValue,
  readOnly: z.boolean().optional(),
});
export type ParamDef = z.infer<typeof ParamDefSchema>;

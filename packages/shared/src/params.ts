import { z } from "zod";

/** `User` params are Look params that end users may also control. */
export const ParamPage = z.enum(["Look", "User", "Config", "Status"]);
export type ParamPage = z.infer<typeof ParamPage>;

/** Pages that make up the look (captured by presets, shown on the admin Live page). */
export const LOOK_PAGES: readonly ParamPage[] = ["Look", "User"];
export function isLookPage(page: ParamPage | string): boolean {
  return page === "Look" || page === "User";
}

/**
 * Installation-wide controls. They can live on a User page so end users can
 * set them, but presets must not store or recall them.
 */
const GLOBAL_PARAM_NAMES = new Set(["Animationcrossfade", "Colourcrossfade"]);
export function isGlobalParam(name: string): boolean {
  return GLOBAL_PARAM_NAMES.has(name);
}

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
  /** End-user range for User-page params (TD slider range). */
  userMin: z.number().optional(),
  userMax: z.number().optional(),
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

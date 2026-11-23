import type {
  ColourRampKey,
  ParamDef,
  ParamValue,
  Plugin,
  Role,
} from "@handoff/shared";

const MAX_STRING_LENGTH = 200;

export function parseRole(raw: string | null | undefined): Role {
  return raw === "user" ? "user" : "admin";
}

/** End users see public scenes plus every end-user preset. */
export function userCanSeePreset(p: { public: boolean; createdBy: Role }): boolean {
  return p.public || p.createdBy === "user";
}

/** End users may change only what end users created. */
export function userOwns(item: { createdBy: Role }): boolean {
  return item.createdBy === "user";
}

export function canUserSetParam(def: ParamDef | undefined): def is ParamDef {
  return !!def && def.page === "User" && !def.readOnly;
}

/** What an end-user client may see: User params only, no paths or tables. */
export function userPluginView(plugins: Plugin[]): Plugin[] {
  const out: Plugin[] = [];
  for (const p of plugins) {
    const params = p.params.filter((x) => x.page === "User");
    const switchable = p.type === "source" && p.switchIndex != null;
    if (!params.length && !switchable && p.type !== "colour") continue;
    out.push({
      id: p.id,
      name: p.name,
      type: p.type,
      switchIndex: p.switchIndex,
      params,
    });
  }
  return out;
}

export function pluginsForRole(plugins: Plugin[], role: Role): Plugin[] {
  return role === "admin" ? plugins : userPluginView(plugins);
}

function clampNumber(n: number, lo: number | undefined, hi: number | undefined): number {
  let v = n;
  if (lo !== undefined) v = Math.max(lo, v);
  if (hi !== undefined) v = Math.min(hi, v);
  return v;
}

/**
 * Clamp an end-user value to the param's user range (TD slider range), falling
 * back to its hard limits. Returns undefined when the value is not acceptable.
 */
export function clampUserValue(def: ParamDef, value: ParamValue): ParamValue | undefined {
  const lo = def.userMin ?? def.min;
  const hi = def.userMax ?? def.max;
  switch (def.style) {
    case "Toggle":
      return typeof value === "boolean" || typeof value === "number" ? value : undefined;
    case "Menu":
    case "StrMenu":
      if (typeof value !== "string") return undefined;
      if (def.menuNames?.length && !def.menuNames.includes(value)) return undefined;
      return value;
    case "Str":
      return typeof value === "string" ? value.slice(0, MAX_STRING_LENGTH) : undefined;
    case "Float":
    case "Int": {
      if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
      const v = clampNumber(value, lo, hi);
      return def.style === "Int" ? Math.round(v) : v;
    }
    case "RGB":
    case "RGBA":
    case "XY":
    case "XYZ":
    case "UV":
    case "UVW": {
      if (!Array.isArray(value)) return undefined;
      const nums = value as unknown[];
      if (!nums.every((x) => typeof x === "number" && Number.isFinite(x))) return undefined;
      const size = def.size ?? nums.length;
      if (nums.length !== size) return undefined;
      // Colour channels are always 0-1 for end users, whatever the TD range says.
      const isColour = def.style === "RGB" || def.style === "RGBA";
      return (nums as number[]).map((x) =>
        isColour ? clampNumber(x, 0, 1) : clampNumber(x, lo, hi),
      );
    }
    default:
      return undefined;
  }
}

/**
 * End users may recolour the current ramp but not move, add or remove stops.
 * Returns the accepted keys (positions taken from the current ramp) or undefined.
 */
export function userRampKeys(
  current: ColourRampKey[],
  requested: ColourRampKey[],
): ColourRampKey[] | undefined {
  if (requested.length !== current.length) return undefined;
  const sorted = [...requested].sort((a, b) => a.pos - b.pos);
  const out: ColourRampKey[] = [];
  for (let i = 0; i < current.length; i++) {
    const cur = current[i]!;
    const req = sorted[i]!;
    if (Math.abs(req.pos - cur.pos) > 1e-4) return undefined;
    out.push({
      pos: cur.pos,
      r: clampNumber(req.r, 0, 1),
      g: clampNumber(req.g, 0, 1),
      b: clampNumber(req.b, 0, 1),
      a: cur.a,
    });
  }
  return out;
}

import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  isGlobalParam,
  type ColourRampKey,
  type ColourRampOperand,
  type CreatePreset,
  type Preset,
  type PresetParam,
  type Role,
  type UpdatePreset,
} from "@handoff/shared";
import { parseRole } from "../access.js";
import type { Db } from "../db/index.js";
import { schema } from "../db/index.js";
import type { Registry } from "../registry.js";
import type { OscSender } from "../td/osc.js";
import type { ColourRampService } from "./colourRamps.js";

function parseRampKeys(raw: string | null | undefined): ColourRampKey[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ColourRampKey[];
    return Array.isArray(parsed) && parsed.length >= 2 ? parsed : null;
  } catch {
    return null;
  }
}

function parseRampOperand(raw: string | null | undefined): ColourRampOperand | null {
  if (raw === "add" || raw === "multiply" || raw === "off") return raw;
  return null;
}

function withoutGlobalParams(params: PresetParam[]): PresetParam[] {
  return params.filter((p) => !isGlobalParam(p.name));
}

function rowToPreset(row: typeof schema.presets.$inferSelect): Preset {
  return {
    id: row.id,
    name: row.name,
    activeSource: row.activeSource,
    params: withoutGlobalParams(JSON.parse(row.paramsJson) as PresetParam[]),
    rampKeys: parseRampKeys(row.rampKeysJson),
    rampOperand: parseRampOperand(row.rampOperand),
    public: row.public === 1,
    createdBy: parseRole(row.createdBy),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PresetService {
  private colourRamps: ColourRampService | null = null;

  constructor(
    private db: Db,
    private registry: Registry,
    private osc: OscSender,
  ) {}

  setColourRampService(service: ColourRampService) {
    this.colourRamps = service;
  }

  list(): Preset[] {
    return this.db.select().from(schema.presets).all().map(rowToPreset);
  }

  get(id: string): Preset | undefined {
    const row = this.db
      .select()
      .from(schema.presets)
      .where(eq(schema.presets.id, id))
      .get();
    return row ? rowToPreset(row) : undefined;
  }

  create(input: CreatePreset, createdBy: Role = "admin"): Preset {
    const now = new Date().toISOString();
    const params = withoutGlobalParams(
      input.fromCurrent || !input.params ? this.registry.getLookParams() : input.params,
    );
    const activeSource =
      input.activeSource !== undefined
        ? input.activeSource
        : this.registry.activeSource;
    const fromLive = input.fromCurrent || !input.params;
    const live = fromLive ? this.colourRamps?.getCurrent() : null;
    const rampKeys =
      input.rampKeys !== undefined
        ? input.rampKeys
        : fromLive
          ? (live?.keys ?? null)
          : null;
    const rampOperand =
      input.rampOperand !== undefined
        ? input.rampOperand
        : fromLive
          ? (live?.operand ?? null)
          : null;
    const preset: Preset = {
      id: nanoid(),
      name: input.name,
      activeSource: activeSource ?? null,
      params,
      rampKeys,
      rampOperand,
      public: input.public ?? false,
      createdBy,
      createdAt: now,
      updatedAt: now,
    };
    this.db
      .insert(schema.presets)
      .values({
        id: preset.id,
        name: preset.name,
        activeSource: preset.activeSource,
        paramsJson: JSON.stringify(preset.params),
        rampKeysJson: preset.rampKeys ? JSON.stringify(preset.rampKeys) : null,
        rampOperand: preset.rampOperand,
        public: preset.public ? 1 : 0,
        createdBy: preset.createdBy,
        createdAt: preset.createdAt,
        updatedAt: preset.updatedAt,
      })
      .run();
    return preset;
  }

  update(id: string, input: UpdatePreset): Preset | undefined {
    const existing = this.get(id);
    if (!existing) return undefined;
    // Re-capture the live look first; explicit fields in the same request still win.
    const liveParams = input.fromCurrent ? this.registry.getLookParams() : [];
    if (input.fromCurrent && (!this.registry.health.tdConnected || liveParams.length === 0)) {
      // Without TouchDesigner the registry only holds the demo schema: capturing it would wipe the preset.
      throw Object.assign(new Error("TouchDesigner isn't connected, so there is no current look to save"), {
        statusCode: 409,
      });
    }
    const live = input.fromCurrent ? this.colourRamps?.getCurrent() : null;
    const base: Preset = input.fromCurrent
      ? {
          ...existing,
          activeSource: this.registry.activeSource ?? null,
          params: liveParams,
          rampKeys: live?.keys ?? null,
          rampOperand: live?.operand ?? null,
        }
      : existing;
    const updated: Preset = {
      ...base,
      name: input.name ?? existing.name,
      activeSource:
        input.activeSource !== undefined ? input.activeSource : base.activeSource,
      params: withoutGlobalParams(input.params ?? base.params),
      rampKeys: input.rampKeys !== undefined ? input.rampKeys : base.rampKeys,
      rampOperand:
        input.rampOperand !== undefined ? input.rampOperand : base.rampOperand,
      public: input.public ?? existing.public,
      updatedAt: new Date().toISOString(),
    };
    this.db
      .update(schema.presets)
      .set({
        name: updated.name,
        activeSource: updated.activeSource,
        paramsJson: JSON.stringify(updated.params),
        rampKeysJson: updated.rampKeys ? JSON.stringify(updated.rampKeys) : null,
        rampOperand: updated.rampOperand,
        public: updated.public ? 1 : 0,
        updatedAt: updated.updatedAt,
      })
      .where(eq(schema.presets.id, id))
      .run();
    return updated;
  }

  delete(id: string): boolean {
    const res = this.db
      .delete(schema.presets)
      .where(eq(schema.presets.id, id))
      .run();
    return res.changes > 0;
  }

  recall(id: string): Preset | undefined {
    const preset = this.get(id);
    if (!preset) return undefined;
    if (preset.activeSource) {
      const idx = this.registry.switchIndexFor(preset.activeSource);
      if (idx != null) {
        this.osc.setActiveSourceIndex(idx);
        this.registry.setActiveSource(preset.activeSource);
      }
    }
    for (const p of preset.params) {
      if (isGlobalParam(p.name)) continue;
      this.registry.setParam(p.pluginId, p.name, p.value, true);
      this.osc.sendParam(p.pluginId, p.name, p.value);
    }
    if (this.colourRamps && (preset.rampKeys || preset.rampOperand)) {
      this.colourRamps.setCurrent({
        ...(preset.rampKeys ? { keys: preset.rampKeys } : {}),
        ...(preset.rampOperand ? { operand: preset.rampOperand } : {}),
      });
    }
    return preset;
  }
}

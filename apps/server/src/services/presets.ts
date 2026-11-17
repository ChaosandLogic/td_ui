import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import type {
  CreatePreset,
  Preset,
  PresetParam,
  UpdatePreset,
} from "@handoff/shared";
import type { Db } from "../db/index.js";
import { schema } from "../db/index.js";
import type { Registry } from "../registry.js";
import type { OscSender } from "../td/osc.js";

function rowToPreset(row: typeof schema.presets.$inferSelect): Preset {
  return {
    id: row.id,
    name: row.name,
    activeSource: row.activeSource,
    params: JSON.parse(row.paramsJson) as PresetParam[],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PresetService {
  constructor(
    private db: Db,
    private registry: Registry,
    private osc: OscSender,
  ) {}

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

  create(input: CreatePreset): Preset {
    const now = new Date().toISOString();
    const params =
      input.fromCurrent || !input.params
        ? this.registry.getLookParams()
        : input.params;
    const activeSource =
      input.activeSource !== undefined
        ? input.activeSource
        : this.registry.activeSource;
    const preset: Preset = {
      id: nanoid(),
      name: input.name,
      activeSource: activeSource ?? null,
      params,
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
        createdAt: preset.createdAt,
        updatedAt: preset.updatedAt,
      })
      .run();
    return preset;
  }

  update(id: string, input: UpdatePreset): Preset | undefined {
    const existing = this.get(id);
    if (!existing) return undefined;
    const updated: Preset = {
      ...existing,
      name: input.name ?? existing.name,
      activeSource:
        input.activeSource !== undefined ? input.activeSource : existing.activeSource,
      params: input.params ?? existing.params,
      updatedAt: new Date().toISOString(),
    };
    this.db
      .update(schema.presets)
      .set({
        name: updated.name,
        activeSource: updated.activeSource,
        paramsJson: JSON.stringify(updated.params),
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
      this.registry.setParam(p.pluginId, p.name, p.value, true);
      this.osc.sendParam(p.pluginId, p.name, p.value);
    }
    return preset;
  }
}

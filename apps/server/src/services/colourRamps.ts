import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  DEFAULT_COLOUR_RAMP_KEYS,
  DEFAULT_COLOUR_RAMP_OPERAND,
  type ColourRamp,
  type ColourRampKey,
  type ColourRampOperand,
  type ColourRampState,
  type CreateColourRamp,
  type UpdateColourRamp,
} from "@handoff/shared";
import type { Db } from "../db/index.js";
import { schema } from "../db/index.js";
import type { SettingsService } from "./settings.js";

const CURRENT_KEY = "colour_ramp_current";

function normalizeOperand(value: unknown): ColourRampOperand {
  if (value === "multiply" || value === "off") return value;
  return "add";
}

function normalizeKeys(keys: ColourRampKey[]): ColourRampKey[] {
  return [...keys]
    .map((k) => ({
      pos: Math.min(1, Math.max(0, Number(k.pos) || 0)),
      r: Number(k.r) || 0,
      g: Number(k.g) || 0,
      b: Number(k.b) || 0,
      a: k.a === undefined ? 1 : Number(k.a) || 0,
    }))
    .sort((a, b) => a.pos - b.pos);
}

function rowToRamp(row: typeof schema.colourRamps.$inferSelect): ColourRamp {
  return {
    id: row.id,
    name: row.name,
    keys: JSON.parse(row.keysJson) as ColourRampKey[],
    operand: normalizeOperand(row.operand),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export type ColourRampPush = (state: ColourRampState) => void;

export class ColourRampService {
  private push: ColourRampPush | null = null;

  constructor(
    private db: Db,
    private settings: SettingsService,
  ) {}

  /** Wire the TD push after TdLink is constructed (avoids a circular ctor graph). */
  setPushHandler(handler: ColourRampPush) {
    this.push = handler;
  }

  getCurrent(): ColourRampState {
    const raw = this.settings.get(CURRENT_KEY);
    if (!raw) {
      return {
        keys: DEFAULT_COLOUR_RAMP_KEYS.map((k) => ({ ...k })),
        operand: DEFAULT_COLOUR_RAMP_OPERAND,
      };
    }
    try {
      const parsed = JSON.parse(raw) as
        | ColourRampKey[]
        | { keys?: ColourRampKey[]; operand?: string };
      // Legacy: bare keys array
      if (Array.isArray(parsed)) {
        if (parsed.length < 2) {
          return {
            keys: DEFAULT_COLOUR_RAMP_KEYS.map((k) => ({ ...k })),
            operand: DEFAULT_COLOUR_RAMP_OPERAND,
          };
        }
        return { keys: normalizeKeys(parsed), operand: DEFAULT_COLOUR_RAMP_OPERAND };
      }
      const keys = Array.isArray(parsed.keys) ? parsed.keys : null;
      if (!keys || keys.length < 2) {
        return {
          keys: DEFAULT_COLOUR_RAMP_KEYS.map((k) => ({ ...k })),
          operand: normalizeOperand(parsed.operand),
        };
      }
      return {
        keys: normalizeKeys(keys),
        operand: normalizeOperand(parsed.operand),
      };
    } catch {
      return {
        keys: DEFAULT_COLOUR_RAMP_KEYS.map((k) => ({ ...k })),
        operand: DEFAULT_COLOUR_RAMP_OPERAND,
      };
    }
  }

  getCurrentKeys(): ColourRampKey[] {
    return this.getCurrent().keys;
  }

  getCurrentOperand(): ColourRampOperand {
    return this.getCurrent().operand;
  }

  setCurrent(
    patch: { keys?: ColourRampKey[]; operand?: ColourRampOperand },
    opts?: { push?: boolean },
  ): ColourRampState {
    const current = this.getCurrent();
    const next: ColourRampState = {
      keys: patch.keys ? normalizeKeys(patch.keys) : current.keys,
      operand: patch.operand ? normalizeOperand(patch.operand) : current.operand,
    };
    this.settings.set(CURRENT_KEY, JSON.stringify(next));
    if (opts?.push !== false) {
      this.push?.(next);
    }
    return next;
  }

  /** @deprecated Prefer setCurrent — kept for look-preset recall of keys only. */
  setCurrentKeys(keys: ColourRampKey[], opts?: { push?: boolean }) {
    return this.setCurrent({ keys }, opts).keys;
  }

  /** Re-send stored state to TouchDesigner (e.g. on reconnect). */
  reapplyToTd() {
    this.push?.(this.getCurrent());
  }

  list(): ColourRamp[] {
    return this.db.select().from(schema.colourRamps).all().map(rowToRamp);
  }

  get(id: string): ColourRamp | undefined {
    const row = this.db
      .select()
      .from(schema.colourRamps)
      .where(eq(schema.colourRamps.id, id))
      .get();
    return row ? rowToRamp(row) : undefined;
  }

  create(input: CreateColourRamp): ColourRamp {
    const now = new Date().toISOString();
    const current = this.getCurrent();
    const keys =
      input.fromCurrent || !input.keys
        ? current.keys
        : normalizeKeys(input.keys);
    const operand =
      input.operand ??
      (input.fromCurrent || !input.keys ? current.operand : DEFAULT_COLOUR_RAMP_OPERAND);
    const ramp: ColourRamp = {
      id: nanoid(),
      name: input.name,
      keys,
      operand: normalizeOperand(operand),
      createdAt: now,
      updatedAt: now,
    };
    this.db
      .insert(schema.colourRamps)
      .values({
        id: ramp.id,
        name: ramp.name,
        keysJson: JSON.stringify(ramp.keys),
        operand: ramp.operand,
        createdAt: ramp.createdAt,
        updatedAt: ramp.updatedAt,
      })
      .run();
    return ramp;
  }

  update(id: string, input: UpdateColourRamp): ColourRamp | undefined {
    const existing = this.get(id);
    if (!existing) return undefined;
    const updated: ColourRamp = {
      ...existing,
      name: input.name ?? existing.name,
      keys: input.keys ? normalizeKeys(input.keys) : existing.keys,
      operand: input.operand ? normalizeOperand(input.operand) : existing.operand,
      updatedAt: new Date().toISOString(),
    };
    this.db
      .update(schema.colourRamps)
      .set({
        name: updated.name,
        keysJson: JSON.stringify(updated.keys),
        operand: updated.operand,
        updatedAt: updated.updatedAt,
      })
      .where(eq(schema.colourRamps.id, id))
      .run();
    return updated;
  }

  delete(id: string): boolean {
    const res = this.db
      .delete(schema.colourRamps)
      .where(eq(schema.colourRamps.id, id))
      .run();
    return res.changes > 0;
  }

  /** Apply palette + composite mode — does not change source or look params. */
  recall(id: string): ColourRamp | undefined {
    const ramp = this.get(id);
    if (!ramp) return undefined;
    this.setCurrent({ keys: ramp.keys, operand: ramp.operand });
    return ramp;
  }
}

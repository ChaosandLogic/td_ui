import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  COLOUR_RAMP_SPEED_MAX,
  COLOUR_RAMP_SPEED_MIN,
  DEFAULT_COLOUR_RAMP_KEYS,
  DEFAULT_COLOUR_RAMP_OPERAND,
  DEFAULT_COLOUR_RAMP_SPEED,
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

function normalizeSpeed(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_COLOUR_RAMP_SPEED;
  return Math.min(COLOUR_RAMP_SPEED_MAX, Math.max(COLOUR_RAMP_SPEED_MIN, n));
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

function defaultKeys(): ColourRampKey[] {
  return DEFAULT_COLOUR_RAMP_KEYS.map((k) => ({ ...k }));
}

function rowToRamp(row: typeof schema.colourRamps.$inferSelect): ColourRamp {
  return {
    id: row.id,
    name: row.name,
    keys: JSON.parse(row.keysJson) as ColourRampKey[],
    operand: normalizeOperand(row.operand),
    speed: normalizeSpeed(row.speed),
    public: row.public === 1,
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
        keys: defaultKeys(),
        operand: DEFAULT_COLOUR_RAMP_OPERAND,
        speed: DEFAULT_COLOUR_RAMP_SPEED,
      };
    }
    try {
      const parsed = JSON.parse(raw) as
        | ColourRampKey[]
        | { keys?: ColourRampKey[]; operand?: string; speed?: number };
      // Legacy: bare keys array
      if (Array.isArray(parsed)) {
        return {
          keys: parsed.length < 2 ? defaultKeys() : normalizeKeys(parsed),
          operand: DEFAULT_COLOUR_RAMP_OPERAND,
          speed: DEFAULT_COLOUR_RAMP_SPEED,
        };
      }
      const keys = Array.isArray(parsed.keys) ? parsed.keys : null;
      return {
        keys: !keys || keys.length < 2 ? defaultKeys() : normalizeKeys(keys),
        operand: normalizeOperand(parsed.operand),
        speed: normalizeSpeed(parsed.speed),
      };
    } catch {
      return {
        keys: defaultKeys(),
        operand: DEFAULT_COLOUR_RAMP_OPERAND,
        speed: DEFAULT_COLOUR_RAMP_SPEED,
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
    patch: { keys?: ColourRampKey[]; operand?: ColourRampOperand; speed?: number },
    opts?: { push?: boolean },
  ): ColourRampState {
    const current = this.getCurrent();
    const next: ColourRampState = {
      keys: patch.keys ? normalizeKeys(patch.keys) : current.keys,
      operand: patch.operand ? normalizeOperand(patch.operand) : current.operand,
      speed: patch.speed !== undefined ? normalizeSpeed(patch.speed) : current.speed,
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
    const useCurrent = input.fromCurrent || !input.keys;
    const keys = useCurrent ? current.keys : normalizeKeys(input.keys!);
    const operand =
      input.operand ?? (useCurrent ? current.operand : DEFAULT_COLOUR_RAMP_OPERAND);
    const speed =
      input.speed ?? (useCurrent ? current.speed : DEFAULT_COLOUR_RAMP_SPEED);
    const ramp: ColourRamp = {
      id: nanoid(),
      name: input.name,
      keys,
      operand: normalizeOperand(operand),
      speed: normalizeSpeed(speed),
      public: input.public ?? false,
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
        speed: ramp.speed,
        public: ramp.public ? 1 : 0,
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
      speed: input.speed !== undefined ? normalizeSpeed(input.speed) : existing.speed,
      public: input.public ?? existing.public,
      updatedAt: new Date().toISOString(),
    };
    this.db
      .update(schema.colourRamps)
      .set({
        name: updated.name,
        keysJson: JSON.stringify(updated.keys),
        operand: updated.operand,
        speed: updated.speed,
        public: updated.public ? 1 : 0,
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

  /** Apply palette, composite mode and speed — does not change source or look params. */
  recall(id: string): ColourRamp | undefined {
    const ramp = this.get(id);
    if (!ramp) return undefined;
    this.setCurrent({ keys: ramp.keys, operand: ramp.operand, speed: ramp.speed });
    return ramp;
  }
}

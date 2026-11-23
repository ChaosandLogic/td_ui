import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import type {
  CreateSchedule,
  Role,
  ScheduleRepeat,
  ScheduleRule,
  ScheduleTargetType,
  UpdateSchedule,
} from "@handoff/shared";
import { parseRole } from "../access.js";
import type { Db } from "../db/index.js";
import { schema } from "../db/index.js";

function parseRepeat(raw: string | null | undefined): ScheduleRepeat {
  if (raw === "daily" || raw === "weekly" || raw === "once") return raw;
  return "once";
}

function rowToRule(row: typeof schema.schedules.$inferSelect): ScheduleRule | null {
  const repeat = parseRepeat(row.repeat);
  const days = (() => {
    try {
      return JSON.parse(row.daysJson) as number[];
    } catch {
      return [];
    }
  })();

  // One-shot rules need a valid date; daily/weekly do not.
  if (repeat === "once" && (!row.date || !/^\d{4}-\d{2}-\d{2}$/.test(row.date))) {
    return null;
  }
  if (repeat === "weekly" && (!Array.isArray(days) || days.length < 1)) {
    return null;
  }

  const targetType = (
    row.targetType === "preset" ? "preset" : "playlist"
  ) as ScheduleTargetType;

  return {
    id: row.id,
    name: row.name,
    targetType,
    presetId: row.presetId ?? null,
    playlistId: row.playlistId ?? null,
    repeat,
    date: row.date ?? null,
    days: Array.isArray(days) ? days : [],
    startTime: row.startTime,
    endTime: row.endTime,
    priority: row.priority,
    timezone: row.timezone,
    enabled: row.enabled === 1,
    createdBy: parseRole(row.createdBy),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function resolveTarget(
  input: { targetType?: ScheduleTargetType; presetId?: string | null; playlistId?: string | null },
  fallback?: ScheduleRule,
): { targetType: ScheduleTargetType; presetId: string | null; playlistId: string | null } {
  const targetType =
    input.targetType ??
    fallback?.targetType ??
    (input.presetId && !input.playlistId ? "preset" : "playlist");
  if (targetType === "playlist") {
    return {
      targetType,
      playlistId: input.playlistId ?? fallback?.playlistId ?? null,
      presetId: null,
    };
  }
  return {
    targetType: "preset",
    presetId: input.presetId ?? fallback?.presetId ?? null,
    playlistId: null,
  };
}

function resolveRepeat(
  input: { repeat?: ScheduleRepeat; date?: string | null; days?: number[] },
  fallback?: ScheduleRule,
): { repeat: ScheduleRepeat; date: string | null; days: number[] } {
  const repeat = input.repeat ?? fallback?.repeat ?? "once";
  if (repeat === "once") {
    return {
      repeat,
      date: input.date !== undefined ? input.date : (fallback?.date ?? null),
      days: [],
    };
  }
  if (repeat === "weekly") {
    return {
      repeat,
      date: null,
      days: input.days ?? fallback?.days ?? [],
    };
  }
  return { repeat: "daily", date: null, days: [] };
}

function assertComplete(rule: ScheduleRule) {
  if (rule.targetType === "playlist" && !rule.playlistId) {
    throw new Error("playlistId is required when targetType is playlist");
  }
  if (rule.targetType === "preset" && !rule.presetId) {
    throw new Error("presetId is required when targetType is preset");
  }
  if (rule.repeat === "once" && !rule.date) {
    throw new Error("date is required when repeat is once");
  }
  if (rule.repeat === "weekly" && rule.days.length < 1) {
    throw new Error("days is required when repeat is weekly");
  }
}

export class ScheduleService {
  constructor(private db: Db) {}

  list(): ScheduleRule[] {
    return this.db
      .select()
      .from(schema.schedules)
      .all()
      .map(rowToRule)
      .filter((r): r is ScheduleRule => r != null)
      .sort((a, b) => {
        const aKey = a.date ?? a.repeat;
        const bKey = b.date ?? b.repeat;
        if (aKey === bKey) return a.startTime.localeCompare(b.startTime);
        return aKey.localeCompare(bKey);
      });
  }

  get(id: string): ScheduleRule | undefined {
    const row = this.db
      .select()
      .from(schema.schedules)
      .where(eq(schema.schedules.id, id))
      .get();
    return row ? rowToRule(row) ?? undefined : undefined;
  }

  create(input: CreateSchedule, createdBy: Role = "admin"): ScheduleRule {
    const now = new Date().toISOString();
    const target = resolveTarget(input);
    const recur = resolveRepeat(input);
    const rule: ScheduleRule = {
      id: nanoid(),
      name: input.name,
      targetType: target.targetType,
      presetId: target.presetId,
      playlistId: target.playlistId,
      repeat: recur.repeat,
      date: recur.date,
      days: recur.days,
      startTime: input.startTime,
      endTime: input.endTime,
      priority: input.priority ?? 0,
      timezone: input.timezone ?? "UTC",
      enabled: input.enabled ?? true,
      createdBy,
      createdAt: now,
      updatedAt: now,
    };
    this.db
      .insert(schema.schedules)
      .values({
        id: rule.id,
        name: rule.name,
        targetType: rule.targetType,
        presetId: rule.presetId,
        playlistId: rule.playlistId,
        repeat: rule.repeat,
        date: rule.date,
        daysJson: JSON.stringify(rule.days),
        startTime: rule.startTime,
        endTime: rule.endTime,
        priority: rule.priority,
        timezone: rule.timezone,
        enabled: rule.enabled ? 1 : 0,
        createdBy: rule.createdBy,
        createdAt: rule.createdAt,
        updatedAt: rule.updatedAt,
      })
      .run();
    return rule;
  }

  update(id: string, input: UpdateSchedule): ScheduleRule | undefined {
    const existing = this.get(id);
    if (!existing) return undefined;
    const target = resolveTarget(input, existing);
    const recur = resolveRepeat(input, existing);
    const rule: ScheduleRule = {
      ...existing,
      ...input,
      targetType: target.targetType,
      presetId: target.presetId,
      playlistId: target.playlistId,
      repeat: recur.repeat,
      date: recur.date,
      days: recur.days,
      enabled: input.enabled ?? existing.enabled,
      updatedAt: new Date().toISOString(),
    };
    assertComplete(rule);
    this.db
      .update(schema.schedules)
      .set({
        name: rule.name,
        targetType: rule.targetType,
        presetId: rule.presetId,
        playlistId: rule.playlistId,
        repeat: rule.repeat,
        date: rule.date,
        daysJson: JSON.stringify(rule.days),
        startTime: rule.startTime,
        endTime: rule.endTime,
        priority: rule.priority,
        timezone: rule.timezone,
        enabled: rule.enabled ? 1 : 0,
        updatedAt: rule.updatedAt,
      })
      .where(eq(schema.schedules.id, id))
      .run();
    return rule;
  }

  delete(id: string): boolean {
    const res = this.db
      .delete(schema.schedules)
      .where(eq(schema.schedules.id, id))
      .run();
    return res.changes > 0;
  }
}

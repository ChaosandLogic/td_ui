import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import type {
  CreateSchedule,
  ScheduleRule,
  UpdateSchedule,
} from "@handoff/shared";
import type { Db } from "../db/index.js";
import { schema } from "../db/index.js";

function rowToRule(row: typeof schema.schedules.$inferSelect): ScheduleRule {
  return {
    id: row.id,
    name: row.name,
    presetId: row.presetId,
    days: JSON.parse(row.daysJson) as number[],
    startTime: row.startTime,
    endTime: row.endTime,
    priority: row.priority,
    timezone: row.timezone,
    enabled: row.enabled === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class ScheduleService {
  constructor(private db: Db) {}

  list(): ScheduleRule[] {
    return this.db.select().from(schema.schedules).all().map(rowToRule);
  }

  get(id: string): ScheduleRule | undefined {
    const row = this.db
      .select()
      .from(schema.schedules)
      .where(eq(schema.schedules.id, id))
      .get();
    return row ? rowToRule(row) : undefined;
  }

  create(input: CreateSchedule): ScheduleRule {
    const now = new Date().toISOString();
    const rule: ScheduleRule = {
      id: nanoid(),
      name: input.name,
      presetId: input.presetId,
      days: input.days,
      startTime: input.startTime,
      endTime: input.endTime,
      priority: input.priority ?? 0,
      timezone: input.timezone ?? "UTC",
      enabled: input.enabled ?? true,
      createdAt: now,
      updatedAt: now,
    };
    this.db
      .insert(schema.schedules)
      .values({
        id: rule.id,
        name: rule.name,
        presetId: rule.presetId,
        daysJson: JSON.stringify(rule.days),
        startTime: rule.startTime,
        endTime: rule.endTime,
        priority: rule.priority,
        timezone: rule.timezone,
        enabled: rule.enabled ? 1 : 0,
        createdAt: rule.createdAt,
        updatedAt: rule.updatedAt,
      })
      .run();
    return rule;
  }

  update(id: string, input: UpdateSchedule): ScheduleRule | undefined {
    const existing = this.get(id);
    if (!existing) return undefined;
    const rule: ScheduleRule = {
      ...existing,
      ...input,
      days: input.days ?? existing.days,
      enabled: input.enabled ?? existing.enabled,
      updatedAt: new Date().toISOString(),
    };
    this.db
      .update(schema.schedules)
      .set({
        name: rule.name,
        presetId: rule.presetId,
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

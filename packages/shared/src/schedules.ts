import { z } from "zod";

export const Weekday = z.number().int().min(0).max(6);
export type Weekday = z.infer<typeof Weekday>;

export const ScheduleRuleSchema = z.object({
  id: z.string(),
  name: z.string(),
  presetId: z.string(),
  days: z.array(Weekday).min(1),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  priority: z.number().int().default(0),
  timezone: z.string().default("UTC"),
  enabled: z.boolean().default(true),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ScheduleRule = z.infer<typeof ScheduleRuleSchema>;

export const CreateScheduleSchema = z.object({
  name: z.string().min(1),
  presetId: z.string(),
  days: z.array(Weekday).min(1),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  priority: z.number().int().optional(),
  timezone: z.string().optional(),
  enabled: z.boolean().optional(),
});
export type CreateSchedule = z.infer<typeof CreateScheduleSchema>;

export const UpdateScheduleSchema = CreateScheduleSchema.partial();
export type UpdateSchedule = z.infer<typeof UpdateScheduleSchema>;

export const ScheduleStateSchema = z.object({
  activeRuleId: z.string().nullable(),
  activePresetId: z.string().nullable(),
  nextRuleId: z.string().nullable(),
  nextAt: z.string().nullable(),
  overrideUntil: z.string().nullable(),
  fallbackPresetId: z.string().nullable(),
});
export type ScheduleState = z.infer<typeof ScheduleStateSchema>;

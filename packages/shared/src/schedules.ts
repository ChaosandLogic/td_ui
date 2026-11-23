import { z } from "zod";
import { Role } from "./auth.js";

/** Calendar date for a one-shot override (YYYY-MM-DD). */
export const ScheduleDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export type ScheduleDate = z.infer<typeof ScheduleDate>;

export const Weekday = z.number().int().min(0).max(6);
export type Weekday = z.infer<typeof Weekday>;

/** 24h wall-clock time (HH:MM). */
export const ScheduleTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "time must be HH:MM (00:00–23:59)");

/** IANA timezone name, e.g. Europe/London. */
export const ScheduleTimezone = z.string().refine(
  (tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  },
  { message: "unknown timezone" },
);

export const ScheduleTargetType = z.enum(["preset", "playlist"]);
export type ScheduleTargetType = z.infer<typeof ScheduleTargetType>;

/** How the time window recurs. */
export const ScheduleRepeat = z.enum(["once", "daily", "weekly"]);
export type ScheduleRepeat = z.infer<typeof ScheduleRepeat>;

function refineScheduleTarget(
  data: {
    targetType?: ScheduleTargetType;
    presetId?: string | null;
    playlistId?: string | null;
  },
  ctx: z.RefinementCtx,
) {
  const type = data.targetType ?? "playlist";
  if (type === "preset") {
    if (!data.presetId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "presetId is required when targetType is preset",
        path: ["presetId"],
      });
    }
  } else if (!data.playlistId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "playlistId is required when targetType is playlist",
      path: ["playlistId"],
    });
  }
}

function refineScheduleRepeat(
  data: {
    repeat?: ScheduleRepeat;
    date?: string | null;
    days?: number[] | null;
  },
  ctx: z.RefinementCtx,
) {
  const repeat = data.repeat ?? "once";
  if (repeat === "once") {
    if (!data.date || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "date is required when repeat is once",
        path: ["date"],
      });
    }
  } else if (repeat === "weekly") {
    if (!data.days || data.days.length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "days is required when repeat is weekly",
        path: ["days"],
      });
    }
  }
}

const ScheduleRuleFields = z.object({
  id: z.string(),
  name: z.string(),
  targetType: ScheduleTargetType.default("playlist"),
  presetId: z.string().nullable().optional(),
  playlistId: z.string().nullable().optional(),
  repeat: ScheduleRepeat.default("once"),
  /** Required when repeat === "once". */
  date: ScheduleDate.nullable().optional(),
  /** Required when repeat === "weekly" (Sun=0 … Sat=6). */
  days: z.array(Weekday).optional().default([]),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  priority: z.number().int().default(0),
  timezone: z.string().default("UTC"),
  enabled: z.boolean().default(true),
  createdBy: Role.default("admin"),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ScheduleRuleSchema = ScheduleRuleFields.superRefine((data, ctx) => {
  refineScheduleTarget(data, ctx);
  refineScheduleRepeat(data, ctx);
});
export type ScheduleRule = z.infer<typeof ScheduleRuleSchema>;

const CreateScheduleFields = z.object({
  name: z.string().min(1),
  targetType: ScheduleTargetType.optional(),
  presetId: z.string().nullable().optional(),
  playlistId: z.string().nullable().optional(),
  repeat: ScheduleRepeat.optional(),
  date: ScheduleDate.nullable().optional(),
  days: z.array(Weekday).optional(),
  startTime: ScheduleTime,
  endTime: ScheduleTime,
  priority: z.number().int().optional(),
  timezone: ScheduleTimezone.optional(),
  enabled: z.boolean().optional(),
});

export const CreateScheduleSchema = CreateScheduleFields.extend({
  /** Honoured for admins only; end users always create end-user items. */
  createdBy: Role.optional(),
}).superRefine((data, ctx) => {
  refineScheduleTarget(
    {
      targetType: data.targetType ?? "playlist",
      presetId: data.presetId,
      playlistId: data.playlistId,
    },
    ctx,
  );
  refineScheduleRepeat(
    {
      repeat: data.repeat ?? "once",
      date: data.date,
      days: data.days,
    },
    ctx,
  );
});
export type CreateSchedule = z.infer<typeof CreateScheduleSchema>;

/**
 * Field-level validation only: target/repeat requirements depend on the stored
 * rule, so the server checks them after merging the patch.
 */
export const UpdateScheduleSchema = CreateScheduleFields.partial();
export type UpdateSchedule = z.infer<typeof UpdateScheduleSchema>;

export const ScheduleStateSchema = z.object({
  activeRuleId: z.string().nullable(),
  activePresetId: z.string().nullable(),
  activePlaylistId: z.string().nullable(),
  nextRuleId: z.string().nullable(),
  nextAt: z.string().nullable(),
  overrideUntil: z.string().nullable(),
  /** @deprecated Prefer baselinePlaylistId — kept for older clients. */
  fallbackPresetId: z.string().nullable(),
  /** Always-on playlist; scheduled playlist overrides apply only during their windows. */
  baselinePlaylistId: z.string().nullable(),
});
export type ScheduleState = z.infer<typeof ScheduleStateSchema>;

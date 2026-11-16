import { DateTime } from "luxon";
import type { ScheduleRule, ScheduleState } from "@handoff/shared";
import { config } from "./config.js";
import type { ScheduleService } from "./services/schedules.js";
import type { PresetService } from "./services/presets.js";
import type { SettingsService } from "./services/settings.js";
import { EventEmitter } from "node:events";

function parseHm(hm: string): { hour: number; minute: number } {
  const [h, m] = hm.split(":").map(Number);
  return { hour: h, minute: m };
}

function isActiveAt(rule: ScheduleRule, now: DateTime): boolean {
  if (!rule.enabled) return false;
  const local = now.setZone(rule.timezone || config.timezone);
  const weekday = local.weekday % 7; // luxon: Mon=1..Sun=7 → Sun=0
  if (!rule.days.includes(weekday)) return false;

  const start = parseHm(rule.startTime);
  const end = parseHm(rule.endTime);
  const minutes = local.hour * 60 + local.minute;
  const startM = start.hour * 60 + start.minute;
  const endM = end.hour * 60 + end.minute;

  if (startM === endM) return true; // all day
  if (startM < endM) return minutes >= startM && minutes < endM;
  // overnight window
  return minutes >= startM || minutes < endM;
}

function nextBoundary(rules: ScheduleRule[], now: DateTime): { ruleId: string; at: DateTime } | null {
  let best: { ruleId: string; at: DateTime } | null = null;
  for (let dayOffset = 0; dayOffset < 8; dayOffset++) {
    for (const rule of rules) {
      if (!rule.enabled) continue;
      const zone = rule.timezone || config.timezone;
      const day = now.setZone(zone).plus({ days: dayOffset }).startOf("day");
      const weekday = day.weekday % 7;
      if (!rule.days.includes(weekday)) continue;
      const start = parseHm(rule.startTime);
      const end = parseHm(rule.endTime);
      const startAt = day.set({ hour: start.hour, minute: start.minute, second: 0 });
      const endAt = day.set({ hour: end.hour, minute: end.minute, second: 0 });
      for (const at of [startAt, endAt]) {
        if (at <= now) continue;
        if (!best || at < best.at) best = { ruleId: rule.id, at };
      }
    }
  }
  return best;
}

export class Scheduler extends EventEmitter {
  private timer: NodeJS.Timeout | null = null;
  private overrideUntil: DateTime | null = null;
  private lastAppliedPresetId: string | null = null;

  state: ScheduleState = {
    activeRuleId: null,
    activePresetId: null,
    nextRuleId: null,
    nextAt: null,
    overrideUntil: null,
    fallbackPresetId: null,
  };

  constructor(
    private schedules: ScheduleService,
    private presets: PresetService,
    private settings: SettingsService,
  ) {
    super();
  }

  start() {
    this.evaluate();
    this.timer = setInterval(() => this.evaluate(), config.schedulerIntervalMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  setFallbackPreset(id: string | null) {
    if (id) this.settings.set("fallbackPresetId", id);
    else this.settings.set("fallbackPresetId", "");
    this.evaluate();
  }

  /** Manual override until next schedule boundary. */
  setManualOverride() {
    const rules = this.schedules.list();
    const next = nextBoundary(rules, DateTime.now());
    this.overrideUntil = next?.at ?? DateTime.now().plus({ hours: 1 });
    this.state.overrideUntil = this.overrideUntil.toISO();
    this.emit("state", this.state);
  }

  clearOverride() {
    this.overrideUntil = null;
    this.state.overrideUntil = null;
    this.evaluate();
  }

  evaluate() {
    const now = DateTime.now();
    const fallbackId = this.settings.get("fallbackPresetId") || null;
    this.state.fallbackPresetId = fallbackId || null;

    if (this.overrideUntil && now < this.overrideUntil) {
      this.state.overrideUntil = this.overrideUntil.toISO();
      const next = nextBoundary(this.schedules.list(), now);
      this.state.nextRuleId = next?.ruleId ?? null;
      this.state.nextAt = next?.at.toISO() ?? null;
      this.emit("state", this.state);
      return;
    }
    this.overrideUntil = null;
    this.state.overrideUntil = null;

    const rules = this.schedules.list();
    const active = rules
      .filter((r) => isActiveAt(r, now))
      .sort((a, b) => b.priority - a.priority)[0];

    const next = nextBoundary(rules, now);
    this.state.activeRuleId = active?.id ?? null;
    this.state.nextRuleId = next?.ruleId ?? null;
    this.state.nextAt = next?.at.toISO() ?? null;

    const targetPresetId = active?.presetId ?? fallbackId;
    this.state.activePresetId = targetPresetId;

    if (targetPresetId && targetPresetId !== this.lastAppliedPresetId) {
      const recalled = this.presets.recall(targetPresetId);
      if (recalled) {
        this.lastAppliedPresetId = targetPresetId;
      }
    }

    this.emit("state", this.state);
  }

  /** Call after manual preset recall so scheduler doesn't immediately overwrite. */
  noteManualRecall(presetId: string) {
    this.lastAppliedPresetId = presetId;
    this.setManualOverride();
  }
}

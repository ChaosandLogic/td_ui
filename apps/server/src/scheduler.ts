import { DateTime } from "luxon";
import type { ScheduleRule, ScheduleState } from "@handoff/shared";
import { config } from "./config.js";
import type { ScheduleService } from "./services/schedules.js";
import type { PresetService } from "./services/presets.js";
import type { SettingsService } from "./services/settings.js";
import type { PlaylistService } from "./services/playlists.js";
import type { PlaylistPlayer } from "./playlistPlayer.js";
import { EventEmitter } from "node:events";

type AppliedTarget =
  | { type: "preset"; id: string }
  | { type: "playlist"; id: string };

function parseHm(hm: string): { hour: number; minute: number } {
  const [h, m] = hm.split(":").map(Number);
  return { hour: h, minute: m };
}

function dayWindow(
  day: DateTime,
  startTime: string,
  endTime: string,
): { startAt: DateTime; endAt: DateTime } {
  const start = parseHm(startTime);
  const end = parseHm(endTime);
  const startAt = day.set({
    hour: start.hour,
    minute: start.minute,
    second: 0,
    millisecond: 0,
  });
  let endAt = day.set({
    hour: end.hour,
    minute: end.minute,
    second: 0,
    millisecond: 0,
  });
  const startM = start.hour * 60 + start.minute;
  const endM = end.hour * 60 + end.minute;
  if (startM === endM) {
    endAt = day.plus({ days: 1 }).startOf("day");
  } else if (endM <= startM) {
    endAt = endAt.plus({ days: 1 });
  }
  return { startAt, endAt };
}

/** Absolute start/end for a one-shot dated override. */
function onceWindow(rule: ScheduleRule): { startAt: DateTime; endAt: DateTime } | null {
  const zone = rule.timezone || config.timezone;
  if (!rule.date) return null;
  const day = DateTime.fromISO(rule.date, { zone });
  if (!day.isValid) return null;
  return dayWindow(day, rule.startTime, rule.endTime);
}

function isActiveAt(rule: ScheduleRule, now: DateTime): boolean {
  if (!rule.enabled) return false;
  const zone = rule.timezone || config.timezone;
  const local = now.setZone(zone);

  if (rule.repeat === "once") {
    const window = onceWindow(rule);
    if (!window) return false;
    return now >= window.startAt && now < window.endAt;
  }

  const weekday = local.weekday % 7; // luxon Mon=1..Sun=7 → Sun=0
  if (rule.repeat === "weekly" && !rule.days.includes(weekday)) {
    // Overnight weekly: still active after midnight if started previous matching day
    const prevWeekday = (weekday + 6) % 7;
    if (!rule.days.includes(prevWeekday)) return false;
    const prevDay = local.startOf("day").minus({ days: 1 });
    const window = dayWindow(prevDay, rule.startTime, rule.endTime);
    return now >= window.startAt && now < window.endAt;
  }

  // daily, or weekly on a matching weekday
  const today = local.startOf("day");
  const window = dayWindow(today, rule.startTime, rule.endTime);
  if (now >= window.startAt && now < window.endAt) return true;

  // Overnight into today from yesterday (daily always; weekly if yesterday matched)
  if (rule.repeat === "daily" || rule.days.includes((weekday + 6) % 7)) {
    const prev = dayWindow(today.minus({ days: 1 }), rule.startTime, rule.endTime);
    if (now >= prev.startAt && now < prev.endAt) return true;
  }
  return false;
}

function nextBoundary(
  rules: ScheduleRule[],
  now: DateTime,
): { ruleId: string; at: DateTime } | null {
  let best: { ruleId: string; at: DateTime } | null = null;

  const consider = (ruleId: string, at: DateTime) => {
    if (at <= now) return;
    if (!best || at < best.at) best = { ruleId, at };
  };

  for (const rule of rules) {
    if (!rule.enabled) continue;
    const zone = rule.timezone || config.timezone;

    if (rule.repeat === "once") {
      const window = onceWindow(rule);
      if (!window) continue;
      consider(rule.id, window.startAt);
      consider(rule.id, window.endAt);
      continue;
    }

    const localNow = now.setZone(zone);
    // Start at yesterday so an overnight window's end (after midnight) is seen.
    for (let dayOffset = -1; dayOffset < 8; dayOffset++) {
      const day = localNow.startOf("day").plus({ days: dayOffset });
      const weekday = day.weekday % 7;
      if (rule.repeat === "weekly" && !rule.days.includes(weekday)) continue;
      const window = dayWindow(day, rule.startTime, rule.endTime);
      consider(rule.id, window.startAt);
      consider(rule.id, window.endAt);
    }
  }
  return best;
}

function sameTarget(a: AppliedTarget | null, b: AppliedTarget | null): boolean {
  if (!a || !b) return false;
  return a.type === b.type && a.id === b.id;
}

/**
 * Calendar model:
 * - baselinePlaylistId runs indefinitely when no schedule window is active
 * - scheduled playlist overrides apply only during their window (once/daily/weekly)
 * - when the window ends, control returns to the main playlist
 */
export class Scheduler extends EventEmitter {
  private timer: NodeJS.Timeout | null = null;
  private boundaryTimer: NodeJS.Timeout | null = null;
  private overrideUntil: DateTime | null = null;
  private lastApplied: AppliedTarget | null = null;
  private player: PlaylistPlayer | null = null;
  private playlists: PlaylistService | null = null;

  state: ScheduleState = {
    activeRuleId: null,
    activePresetId: null,
    activePlaylistId: null,
    nextRuleId: null,
    nextAt: null,
    overrideUntil: null,
    fallbackPresetId: null,
    baselinePlaylistId: null,
  };

  constructor(
    private schedules: ScheduleService,
    private presets: PresetService,
    private settings: SettingsService,
  ) {
    super();
  }

  setPlaylistPlayer(player: PlaylistPlayer) {
    this.player = player;
  }

  setPlaylistService(playlists: PlaylistService) {
    this.playlists = playlists;
  }

  start() {
    this.evaluate();
    this.timer = setInterval(() => this.evaluate(), config.schedulerIntervalMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.boundaryTimer) clearTimeout(this.boundaryTimer);
    this.boundaryTimer = null;
  }

  setFallbackPreset(id: string | null) {
    if (id) this.settings.set("fallbackPresetId", id);
    else this.settings.set("fallbackPresetId", "");
    this.evaluate();
  }

  /** Always-on main playlist; scheduled overrides temporarily take over. */
  setBaselinePlaylist(id: string | null) {
    if (id) {
      this.settings.set("baselinePlaylistId", id);
      const pl = this.playlists?.get(id);
      if (pl && !pl.loop) {
        this.playlists?.update(id, { loop: true });
      }
    } else {
      this.settings.set("baselinePlaylistId", "");
    }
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

  /** Drop one-off rules whose window has ended — no need to keep them around. */
  private archivePastOneOffs(now: DateTime): string[] {
    const archived: string[] = [];
    for (const rule of this.schedules.list()) {
      if (rule.repeat !== "once") continue;
      const window = onceWindow(rule);
      if (!window || now >= window.endAt) {
        if (this.schedules.delete(rule.id)) archived.push(rule.name);
      }
    }
    if (archived.length) this.emit("archivedOneOffs", archived);
    return archived;
  }

  evaluate() {
    const now = DateTime.now();
    this.archivePastOneOffs(now);

    const fallbackId = this.settings.get("fallbackPresetId") || null;
    const baselineId = this.settings.get("baselinePlaylistId") || null;
    this.state.fallbackPresetId = fallbackId || null;
    this.state.baselinePlaylistId = baselineId || null;

    if (this.overrideUntil && now < this.overrideUntil) {
      this.state.overrideUntil = this.overrideUntil.toISO();
      const next = nextBoundary(this.schedules.list(), now);
      this.state.nextRuleId = next?.ruleId ?? null;
      this.state.nextAt = next?.at.toISO() ?? null;
      this.armBoundaryTimer(next?.at ?? null);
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
    this.armBoundaryTimer(next?.at ?? null);

    let target: AppliedTarget | null = null;
    if (active?.targetType === "playlist" && active.playlistId) {
      target = { type: "playlist", id: active.playlistId };
    } else if (active?.presetId) {
      target = { type: "preset", id: active.presetId };
    } else if (baselineId) {
      target = { type: "playlist", id: baselineId };
    } else if (fallbackId) {
      target = { type: "preset", id: fallbackId };
    }

    this.state.activePresetId = target?.type === "preset" ? target.id : null;
    this.state.activePlaylistId = target?.type === "playlist" ? target.id : null;

    if (!sameTarget(target, this.lastApplied)) {
      this.applyTarget(target);
    } else if (
      target?.type === "playlist" &&
      this.player &&
      !this.player.isActivePlaylist(target.id)
    ) {
      this.applyTarget(target);
    }

    this.emit("state", this.state);
  }

  private armBoundaryTimer(at: DateTime | null) {
    if (this.boundaryTimer) {
      clearTimeout(this.boundaryTimer);
      this.boundaryTimer = null;
    }
    if (!at) return;
    const ms = at.diff(DateTime.now()).as("milliseconds");
    if (ms <= 0 || ms > 24 * 60 * 60 * 1000) return;
    this.boundaryTimer = setTimeout(() => this.evaluate(), ms + 50);
  }

  private applyTarget(target: AppliedTarget | null) {
    if (!target) {
      this.player?.stop();
      this.lastApplied = null;
      return;
    }

    if (target.type === "playlist") {
      const result = this.player?.start(target.id, { reason: "schedule" });
      if (result?.ok) {
        this.lastApplied = target;
      } else {
        this.lastApplied = null;
      }
      return;
    }

    this.player?.stop();
    const recalled = this.presets.recall(target.id);
    if (recalled) {
      this.lastApplied = target;
    } else {
      this.lastApplied = null;
    }
  }

  noteManualRecall(presetId: string) {
    this.player?.stop();
    this.lastApplied = { type: "preset", id: presetId };
    this.state.activePresetId = presetId;
    this.state.activePlaylistId = null;
    this.setManualOverride();
  }

  noteManualPlaylist(playlistId: string) {
    this.lastApplied = { type: "playlist", id: playlistId };
    this.state.activePresetId = null;
    this.state.activePlaylistId = playlistId;
    this.setManualOverride();
    this.emit("state", this.state);
  }

  noteManualStop() {
    this.lastApplied = null;
    this.state.activePlaylistId = null;
  }
}

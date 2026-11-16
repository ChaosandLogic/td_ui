import type {
  CreatePreset,
  CreateSchedule,
  Preset,
  ScheduleRule,
  ScheduleState,
  SystemStatus,
  UpdatePreset,
  UpdateSchedule,
  Plugin,
} from "@handoff/shared";

async function json<T>(res: Promise<Response>): Promise<T> {
  const response = await res;
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || response.statusText);
  }
  return response.json() as Promise<T>;
}

export const api = {
  plugins: () =>
    json<{ plugins: Plugin[]; activeSource: string | null }>(fetch("/api/plugins")),

  patchParams: (id: string, params: Array<{ name: string; value: unknown }>) =>
    json<{ ok: boolean }>(
      fetch(`/api/plugins/${id}/params`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ params }),
      }),
    ),

  setActiveSource: (source: string) =>
    json(fetch("/api/active-source", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source }),
    })),

  status: () => json<SystemStatus>(fetch("/api/status")),

  presets: () => json<{ presets: Preset[] }>(fetch("/api/presets")),

  createPreset: (body: CreatePreset) =>
    json<Preset>(
      fetch("/api/presets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    ),

  updatePreset: (id: string, body: UpdatePreset) =>
    json<Preset>(
      fetch(`/api/presets/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    ),

  deletePreset: (id: string) =>
    json(fetch(`/api/presets/${id}`, { method: "DELETE" })),

  recallPreset: (id: string) =>
    json<Preset>(fetch(`/api/presets/${id}/recall`, { method: "POST" })),

  schedules: () =>
    json<{ rules: ScheduleRule[]; state: ScheduleState }>(fetch("/api/schedules")),

  createSchedule: (body: CreateSchedule) =>
    json<ScheduleRule>(
      fetch("/api/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    ),

  updateSchedule: (id: string, body: UpdateSchedule) =>
    json<ScheduleRule>(
      fetch(`/api/schedules/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    ),

  deleteSchedule: (id: string) =>
    json(fetch(`/api/schedules/${id}`, { method: "DELETE" })),

  setFallback: (presetId: string | null) =>
    json(
      fetch("/api/schedules/fallback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ presetId }),
      }),
    ),

  clearOverride: () =>
    json(fetch("/api/schedules/override/clear", { method: "POST" })),
};

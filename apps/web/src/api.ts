import type {
  AuthStatus,
  ColourRamp,
  ColourRampKey,
  ColourRampOperand,
  ColourRampState,
  CreateColourRamp,
  CreatePlaylist,
  CreatePreset,
  CreateSchedule,
  Playlist,
  PlaylistPlaybackState,
  Preset,
  ScheduleRule,
  ScheduleState,
  SystemStatus,
  UpdateColourRamp,
  UpdatePlaylist,
  UpdatePreset,
  UpdateSchedule,
  Plugin,
} from "@handoff/shared";

export type PublicPreset = Pick<Preset, "id" | "name" | "activeSource" | "public" | "createdBy">;

async function json<T>(res: Promise<Response>): Promise<T> {
  const response = await res;
  if (!response.ok) {
    const text = await response.text();
    let message = text || response.statusText;
    try {
      const body = JSON.parse(text) as { error?: unknown };
      if (typeof body.error === "string") message = body.error;
    } catch {
      /* not JSON — keep raw text */
    }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

export const api = {
  authMe: () => json<AuthStatus>(fetch("/api/auth/me")),

  login: (pin: string) =>
    json<AuthStatus>(
      fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      }),
    ),

  setPin: (pin: string, currentPin?: string) =>
    json<AuthStatus>(
      fetch("/api/auth/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin, currentPin }),
      }),
    ),

  logout: () => json<AuthStatus>(fetch("/api/auth/logout", { method: "POST" })),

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

  /** End-user view: public and end-user presets, without stored param values. */
  scenes: () => json<{ presets: PublicPreset[] }>(fetch("/api/presets")),

  colourRamp: () => json<ColourRampState>(fetch("/api/colour-ramp")),

  setColourRamp: (body: {
    keys?: ColourRampKey[];
    operand?: ColourRampOperand;
    speed?: number;
  }) =>
    json<ColourRampState>(
      fetch("/api/colour-ramp", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    ),

  colourRamps: () =>
    json<{ ramps: ColourRamp[] }>(fetch("/api/colour-ramps")),

  createColourRamp: (body: CreateColourRamp) =>
    json<ColourRamp>(
      fetch("/api/colour-ramps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    ),

  updateColourRamp: (id: string, body: UpdateColourRamp) =>
    json<ColourRamp>(
      fetch(`/api/colour-ramps/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    ),

  deleteColourRamp: (id: string) =>
    json(fetch(`/api/colour-ramps/${id}`, { method: "DELETE" })),

  recallColourRamp: (id: string) =>
    json<ColourRamp>(fetch(`/api/colour-ramps/${id}/recall`, { method: "POST" })),

  playlists: () => json<{ playlists: Playlist[] }>(fetch("/api/playlists")),

  createPlaylist: (body: CreatePlaylist) =>
    json<Playlist>(
      fetch("/api/playlists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    ),

  updatePlaylist: (id: string, body: UpdatePlaylist) =>
    json<Playlist>(
      fetch(`/api/playlists/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    ),

  deletePlaylist: (id: string) =>
    json(fetch(`/api/playlists/${id}`, { method: "DELETE" })),

  playPlaylist: (id: string) =>
    json<PlaylistPlaybackState>(fetch(`/api/playlists/${id}/play`, { method: "POST" })),

  pausePlaylist: () =>
    json<PlaylistPlaybackState>(fetch("/api/playlists/pause", { method: "POST" })),

  resumePlaylist: () =>
    json<PlaylistPlaybackState>(fetch("/api/playlists/resume", { method: "POST" })),

  stopPlaylist: () =>
    json<PlaylistPlaybackState>(fetch("/api/playlists/stop", { method: "POST" })),

  nextPlaylistItem: () =>
    json<PlaylistPlaybackState>(fetch("/api/playlists/next", { method: "POST" })),

  prevPlaylistItem: () =>
    json<PlaylistPlaybackState>(fetch("/api/playlists/prev", { method: "POST" })),

  playlistPlayback: () =>
    json<PlaylistPlaybackState>(fetch("/api/playlists/playback")),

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

  setBaselinePlaylist: (playlistId: string | null) =>
    json<{ ok: true; state: ScheduleState }>(
      fetch("/api/schedules/baseline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playlistId }),
      }),
    ),

  clearOverride: () =>
    json(fetch("/api/schedules/override/clear", { method: "POST" })),
};

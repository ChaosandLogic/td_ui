import { EventEmitter } from "node:events";
import {
  idlePlaylistPlayback,
  type Playlist,
  type PlaylistPlaybackState,
} from "@handoff/shared";
import type { PlaylistService } from "./services/playlists.js";
import type { PresetService } from "./services/presets.js";

export type PlaylistStartReason = "manual" | "schedule";

type AppliedCue = {
  playlistId: string;
  itemIndex: number;
  itemId: string;
  presetId: string;
  durationSec: number;
  startedAtMs: number;
  endsAtMs: number;
};

export class PlaylistPlayer extends EventEmitter {
  private timer: NodeJS.Timeout | null = null;
  private remainingOnPauseMs: number | null = null;
  private current: AppliedCue | null = null;
  private playlistSnapshot: Playlist | null = null;
  private status: PlaylistPlaybackState["status"] = "idle";

  constructor(
    private playlists: PlaylistService,
    private presets: PresetService,
  ) {
    super();
  }

  getState(): PlaylistPlaybackState {
    if (!this.playlistSnapshot || !this.current || this.status === "idle") {
      return idlePlaylistPlayback();
    }
    const now = Date.now();
    let remainingMs: number | null = null;
    if (this.status === "playing") {
      remainingMs = Math.max(0, this.current.endsAtMs - now);
    } else if (this.status === "paused") {
      remainingMs = this.remainingOnPauseMs;
    }
    return {
      status: this.status,
      playlistId: this.playlistSnapshot.id,
      playlistName: this.playlistSnapshot.name,
      itemIndex: this.current.itemIndex,
      itemId: this.current.itemId,
      presetId: this.current.presetId,
      itemCount: this.playlistSnapshot.items.length,
      itemStartedAt: new Date(this.current.startedAtMs).toISOString(),
      endsAt:
        this.status === "playing"
          ? new Date(this.current.endsAtMs).toISOString()
          : null,
      remainingMs,
    };
  }

  /** True when this playlist is already the active playing/paused target. */
  isActivePlaylist(playlistId: string): boolean {
    return (
      this.status !== "idle" &&
      this.playlistSnapshot?.id === playlistId
    );
  }

  start(
    playlistId: string,
    _opts?: { reason?: PlaylistStartReason },
  ): { ok: true; state: PlaylistPlaybackState } | { ok: false; error: string } {
    const playlist = this.playlists.get(playlistId);
    if (!playlist) return { ok: false, error: "playlist not found" };
    if (!playlist.items.length) return { ok: false, error: "playlist is empty" };

    this.clearTimer();
    this.remainingOnPauseMs = null;
    this.playlistSnapshot = playlist;
    const applied = this.applyItem(playlist, 0, new Set());
    if (!applied) {
      this.resetIdle();
      return { ok: false, error: "no playable presets in playlist" };
    }
    this.status = "playing";
    this.armTimer(applied.durationSec * 1000);
    this.emitState();
    return { ok: true, state: this.getState() };
  }

  pause(): PlaylistPlaybackState {
    if (this.status !== "playing" || !this.current) return this.getState();
    this.clearTimer();
    this.remainingOnPauseMs = Math.max(0, this.current.endsAtMs - Date.now());
    this.status = "paused";
    this.emitState();
    return this.getState();
  }

  resume(): PlaylistPlaybackState {
    if (this.status !== "paused" || !this.current || this.remainingOnPauseMs == null) {
      return this.getState();
    }
    const remaining = this.remainingOnPauseMs;
    this.remainingOnPauseMs = null;
    this.current = {
      ...this.current,
      startedAtMs: Date.now() - (this.current.durationSec * 1000 - remaining),
      endsAtMs: Date.now() + remaining,
    };
    this.status = "playing";
    this.armTimer(remaining);
    this.emitState();
    return this.getState();
  }

  stop(): PlaylistPlaybackState {
    this.resetIdle();
    this.emitState();
    return this.getState();
  }

  next(): PlaylistPlaybackState {
    if (!this.playlistSnapshot || this.status === "idle") return this.getState();
    const from = (this.current?.itemIndex ?? -1) + 1;
    return this.jumpTo(from);
  }

  prev(): PlaylistPlaybackState {
    if (!this.playlistSnapshot || this.status === "idle") return this.getState();
    const from = (this.current?.itemIndex ?? 0) - 1;
    if (from < 0) {
      // Restart current item
      return this.jumpTo(this.current?.itemIndex ?? 0);
    }
    return this.jumpTo(from);
  }

  /** Refresh snapshot if the open playlist was edited mid-play. */
  refreshIfCurrent(playlistId: string) {
    if (this.playlistSnapshot?.id !== playlistId || this.status === "idle") return;
    const updated = this.playlists.get(playlistId);
    if (!updated) {
      this.stop();
      return;
    }
    this.playlistSnapshot = updated;
    this.emitState();
  }

  private jumpTo(index: number): PlaylistPlaybackState {
    if (!this.playlistSnapshot) return this.getState();
    this.clearTimer();
    this.remainingOnPauseMs = null;

    const playlist = this.playlists.get(this.playlistSnapshot.id) ?? this.playlistSnapshot;
    this.playlistSnapshot = playlist;

    if (!playlist.items.length) {
      this.resetIdle();
      this.emitState();
      return this.getState();
    }

    let target = index;
    if (target >= playlist.items.length) {
      if (playlist.loop) target = 0;
      else {
        this.resetIdle();
        this.emitState();
        return this.getState();
      }
    }

    const applied = this.applyItem(playlist, target, new Set());
    if (!applied) {
      this.resetIdle();
      this.emitState();
      return this.getState();
    }
    this.status = "playing";
    this.armTimer(applied.durationSec * 1000);
    this.emitState();
    return this.getState();
  }

  private advance() {
    if (!this.playlistSnapshot || !this.current) {
      this.resetIdle();
      this.emitState();
      return;
    }
    const nextIndex = this.current.itemIndex + 1;
    const playlist = this.playlists.get(this.playlistSnapshot.id) ?? this.playlistSnapshot;
    this.playlistSnapshot = playlist;

    if (nextIndex >= playlist.items.length) {
      if (playlist.loop && playlist.items.length > 0) {
        const applied = this.applyItem(playlist, 0, new Set());
        if (applied) {
          this.status = "playing";
          this.armTimer(applied.durationSec * 1000);
          this.emitState();
          return;
        }
      }
      this.resetIdle();
      this.emitState();
      return;
    }

    const applied = this.applyItem(playlist, nextIndex, new Set());
    if (!applied) {
      this.resetIdle();
      this.emitState();
      return;
    }
    this.status = "playing";
    this.armTimer(applied.durationSec * 1000);
    this.emitState();
  }

  /**
   * Apply the item at index, skipping missing presets. Returns null if none playable.
   */
  private applyItem(
    playlist: Playlist,
    startIndex: number,
    visited: Set<number>,
  ): AppliedCue | null {
    if (!playlist.items.length) return null;
    let index = startIndex;
    while (!visited.has(index)) {
      visited.add(index);
      const item = playlist.items[index];
      if (!item) return null;
      const recalled = this.presets.recall(item.presetId);
      if (recalled) {
        const now = Date.now();
        const cue: AppliedCue = {
          playlistId: playlist.id,
          itemIndex: index,
          itemId: item.id,
          presetId: item.presetId,
          durationSec: item.durationSec,
          startedAtMs: now,
          endsAtMs: now + item.durationSec * 1000,
        };
        this.current = cue;
        return cue;
      }
      // Skip missing preset
      index += 1;
      if (index >= playlist.items.length) {
        if (playlist.loop) index = 0;
        else return null;
      }
    }
    return null;
  }

  private armTimer(ms: number) {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.advance();
    }, Math.max(0, ms));
  }

  private clearTimer() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private resetIdle() {
    this.clearTimer();
    this.remainingOnPauseMs = null;
    this.current = null;
    this.playlistSnapshot = null;
    this.status = "idle";
  }

  private emitState() {
    this.emit("state", this.getState());
  }
}

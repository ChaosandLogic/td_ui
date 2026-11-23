import { z } from "zod";
import { Role } from "./auth.js";

export const PlaylistItemSchema = z.object({
  id: z.string(),
  presetId: z.string().min(1),
  durationSec: z.number().int().min(1),
});
export type PlaylistItem = z.infer<typeof PlaylistItemSchema>;

export const PlaylistSchema = z.object({
  id: z.string(),
  name: z.string(),
  loop: z.boolean(),
  items: z.array(PlaylistItemSchema),
  createdBy: Role.default("admin"),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Playlist = z.infer<typeof PlaylistSchema>;

export const CreatePlaylistSchema = z.object({
  name: z.string().min(1),
  loop: z.boolean().optional(),
  items: z.array(PlaylistItemSchema.omit({ id: true })).optional(),
  /** Honoured for admins only; end users always create end-user items. */
  createdBy: Role.optional(),
});
export type CreatePlaylist = z.infer<typeof CreatePlaylistSchema>;

export const UpdatePlaylistItemSchema = z.object({
  id: z.string().optional(),
  presetId: z.string().min(1),
  durationSec: z.number().int().min(1),
});

export const UpdatePlaylistSchema = z.object({
  name: z.string().min(1).optional(),
  loop: z.boolean().optional(),
  items: z.array(UpdatePlaylistItemSchema).optional(),
});
export type UpdatePlaylist = z.infer<typeof UpdatePlaylistSchema>;

export const PlaylistPlaybackStateSchema = z.object({
  status: z.enum(["idle", "playing", "paused"]),
  playlistId: z.string().nullable(),
  playlistName: z.string().nullable(),
  itemIndex: z.number().int().nullable(),
  itemId: z.string().nullable(),
  presetId: z.string().nullable(),
  itemCount: z.number().int().nullable(),
  itemStartedAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  remainingMs: z.number().nullable(),
});
export type PlaylistPlaybackState = z.infer<typeof PlaylistPlaybackStateSchema>;

export const idlePlaylistPlayback = (): PlaylistPlaybackState => ({
  status: "idle",
  playlistId: null,
  playlistName: null,
  itemIndex: null,
  itemId: null,
  presetId: null,
  itemCount: null,
  itemStartedAt: null,
  endsAt: null,
  remainingMs: null,
});

import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import type {
  CreatePlaylist,
  Playlist,
  PlaylistItem,
  Role,
  UpdatePlaylist,
} from "@handoff/shared";
import { parseRole } from "../access.js";
import type { Db } from "../db/index.js";
import { schema } from "../db/index.js";
import type { PresetService } from "./presets.js";
import type { ScheduleService } from "./schedules.js";

function rowToPlaylist(row: typeof schema.playlists.$inferSelect): Playlist {
  return {
    id: row.id,
    name: row.name,
    loop: row.loop === 1,
    items: JSON.parse(row.itemsJson) as PlaylistItem[],
    createdBy: parseRole(row.createdBy),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function normalizeItems(
  items: Array<{ id?: string; presetId: string; durationSec: number }>,
): PlaylistItem[] {
  return items.map((item) => ({
    id: item.id && item.id.length > 0 ? item.id : nanoid(),
    presetId: item.presetId,
    durationSec: item.durationSec,
  }));
}

export class PlaylistService {
  constructor(
    private db: Db,
    private presets: PresetService,
    private schedules: ScheduleService,
  ) {}

  list(): Playlist[] {
    return this.db.select().from(schema.playlists).all().map(rowToPlaylist);
  }

  get(id: string): Playlist | undefined {
    const row = this.db
      .select()
      .from(schema.playlists)
      .where(eq(schema.playlists.id, id))
      .get();
    return row ? rowToPlaylist(row) : undefined;
  }

  create(input: CreatePlaylist, createdBy: Role = "admin"): Playlist {
    const now = new Date().toISOString();
    const items = normalizeItems(input.items ?? []);
    this.assertPresetsExist(items);
    const playlist: Playlist = {
      id: nanoid(),
      name: input.name,
      loop: input.loop ?? true,
      items,
      createdBy,
      createdAt: now,
      updatedAt: now,
    };
    this.db
      .insert(schema.playlists)
      .values({
        id: playlist.id,
        name: playlist.name,
        loop: playlist.loop ? 1 : 0,
        itemsJson: JSON.stringify(playlist.items),
        createdBy: playlist.createdBy,
        createdAt: playlist.createdAt,
        updatedAt: playlist.updatedAt,
      })
      .run();
    return playlist;
  }

  update(id: string, input: UpdatePlaylist): Playlist | undefined {
    const existing = this.get(id);
    if (!existing) return undefined;
    const items =
      input.items !== undefined ? normalizeItems(input.items) : existing.items;
    if (input.items !== undefined) this.assertPresetsExist(items);
    const updated: Playlist = {
      ...existing,
      name: input.name ?? existing.name,
      loop: input.loop ?? existing.loop,
      items,
      updatedAt: new Date().toISOString(),
    };
    this.db
      .update(schema.playlists)
      .set({
        name: updated.name,
        loop: updated.loop ? 1 : 0,
        itemsJson: JSON.stringify(updated.items),
        updatedAt: updated.updatedAt,
      })
      .where(eq(schema.playlists.id, id))
      .run();
    return updated;
  }

  delete(id: string): { ok: true } | { ok: false; reason: "not_found" | "in_use" } {
    const existing = this.get(id);
    if (!existing) return { ok: false, reason: "not_found" };
    const referenced = this.schedules
      .list()
      .some((r) => r.targetType === "playlist" && r.playlistId === id);
    if (referenced) return { ok: false, reason: "in_use" };
    this.db.delete(schema.playlists).where(eq(schema.playlists.id, id)).run();
    return { ok: true };
  }

  private assertPresetsExist(items: PlaylistItem[]) {
    for (const item of items) {
      if (!this.presets.get(item.presetId)) {
        throw new Error(`Unknown preset: ${item.presetId}`);
      }
    }
  }
}

import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { config } from "../config.js";
import * as schema from "./schema.js";

function tableInfo(
  sqlite: InstanceType<typeof Database>,
  table: string,
): Array<{ name: string; notnull: number }> {
  return sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
    notnull: number;
  }>;
}

function hasColumn(sqlite: InstanceType<typeof Database>, table: string, column: string): boolean {
  return tableInfo(sqlite, table).some((r) => r.name === column);
}

function columnNotNull(
  sqlite: InstanceType<typeof Database>,
  table: string,
  column: string,
): boolean {
  const col = tableInfo(sqlite, table).find((r) => r.name === column);
  return col?.notnull === 1;
}

export function createDb() {
  const dir = path.dirname(config.databasePath);
  fs.mkdirSync(dir, { recursive: true });
  const sqlite = new Database(config.databasePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS presets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      active_source TEXT,
      params_json TEXT NOT NULL DEFAULT '[]',
      ramp_keys_json TEXT,
      ramp_operand TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS colour_ramps (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      keys_json TEXT NOT NULL DEFAULT '[]',
      operand TEXT NOT NULL DEFAULT 'add',
      speed REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS playlists (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      loop INTEGER NOT NULL DEFAULT 1,
      items_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS schedules (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT 'playlist',
      preset_id TEXT,
      playlist_id TEXT,
      repeat TEXT NOT NULL DEFAULT 'once',
      date TEXT,
      days_json TEXT NOT NULL DEFAULT '[]',
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 0,
      timezone TEXT NOT NULL DEFAULT 'UTC',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS config_params (
      plugin_id TEXT NOT NULL,
      name TEXT NOT NULL,
      value_json TEXT NOT NULL,
      PRIMARY KEY (plugin_id, name)
    );
  `);

  // Existing DBs created before playlist support
  if (!hasColumn(sqlite, "schedules", "target_type")) {
    sqlite.exec(`ALTER TABLE schedules ADD COLUMN target_type TEXT NOT NULL DEFAULT 'preset'`);
  }
  if (!hasColumn(sqlite, "schedules", "playlist_id")) {
    sqlite.exec(`ALTER TABLE schedules ADD COLUMN playlist_id TEXT`);
  }
  if (!hasColumn(sqlite, "schedules", "date")) {
    sqlite.exec(`ALTER TABLE schedules ADD COLUMN date TEXT`);
  }
  if (!hasColumn(sqlite, "schedules", "repeat")) {
    sqlite.exec(`ALTER TABLE schedules ADD COLUMN repeat TEXT NOT NULL DEFAULT 'once'`);
  }
  // Older schemas required preset_id NOT NULL; playlist rules need it nullable.
  // SQLite cannot ALTER COLUMN nullability — rebuild the table in place.
  if (columnNotNull(sqlite, "schedules", "preset_id")) {
    sqlite.exec(`
      BEGIN;
      CREATE TABLE schedules_new (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        target_type TEXT NOT NULL DEFAULT 'playlist',
        preset_id TEXT,
        playlist_id TEXT,
        repeat TEXT NOT NULL DEFAULT 'once',
        date TEXT,
        days_json TEXT NOT NULL DEFAULT '[]',
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        priority INTEGER NOT NULL DEFAULT 0,
        timezone TEXT NOT NULL DEFAULT 'UTC',
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO schedules_new (
        id, name, target_type, preset_id, playlist_id, repeat, date, days_json,
        start_time, end_time, priority, timezone, enabled, created_at, updated_at
      )
      SELECT
        id,
        name,
        COALESCE(target_type, 'playlist'),
        preset_id,
        playlist_id,
        COALESCE(repeat, 'once'),
        date,
        COALESCE(days_json, '[]'),
        start_time,
        end_time,
        priority,
        timezone,
        enabled,
        created_at,
        updated_at
      FROM schedules;
      DROP TABLE schedules;
      ALTER TABLE schedules_new RENAME TO schedules;
      COMMIT;
    `);
  }
  if (!hasColumn(sqlite, "presets", "ramp_keys_json")) {
    sqlite.exec(`ALTER TABLE presets ADD COLUMN ramp_keys_json TEXT`);
  }
  if (!hasColumn(sqlite, "presets", "ramp_operand")) {
    sqlite.exec(`ALTER TABLE presets ADD COLUMN ramp_operand TEXT`);
  }
  if (!hasColumn(sqlite, "colour_ramps", "operand")) {
    sqlite.exec(`ALTER TABLE colour_ramps ADD COLUMN operand TEXT NOT NULL DEFAULT 'add'`);
  }
  if (!hasColumn(sqlite, "colour_ramps", "speed")) {
    sqlite.exec(`ALTER TABLE colour_ramps ADD COLUMN speed REAL NOT NULL DEFAULT 0`);
  }
  if (!hasColumn(sqlite, "presets", "public")) {
    sqlite.exec(`ALTER TABLE presets ADD COLUMN public INTEGER NOT NULL DEFAULT 0`);
  }
  if (!hasColumn(sqlite, "colour_ramps", "public")) {
    sqlite.exec(`ALTER TABLE colour_ramps ADD COLUMN public INTEGER NOT NULL DEFAULT 0`);
  }
  for (const table of ["presets", "playlists", "schedules"]) {
    if (!hasColumn(sqlite, table, "created_by")) {
      sqlite.exec(`ALTER TABLE ${table} ADD COLUMN created_by TEXT NOT NULL DEFAULT 'admin'`);
    }
  }

  return drizzle(sqlite, { schema });
}

export type Db = ReturnType<typeof createDb>;
export { schema };

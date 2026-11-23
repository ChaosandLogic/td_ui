import { sqliteTable, text, integer, real, primaryKey } from "drizzle-orm/sqlite-core";

export const presets = sqliteTable("presets", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  activeSource: text("active_source"),
  paramsJson: text("params_json").notNull().default("[]"),
  rampKeysJson: text("ramp_keys_json"),
  rampOperand: text("ramp_operand"),
  public: integer("public").notNull().default(0),
  createdBy: text("created_by").notNull().default("admin"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const colourRamps = sqliteTable("colour_ramps", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  keysJson: text("keys_json").notNull().default("[]"),
  operand: text("operand").notNull().default("add"),
  speed: real("speed").notNull().default(0),
  public: integer("public").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const playlists = sqliteTable("playlists", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  loop: integer("loop").notNull().default(1),
  itemsJson: text("items_json").notNull().default("[]"),
  createdBy: text("created_by").notNull().default("admin"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const schedules = sqliteTable("schedules", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  targetType: text("target_type").notNull().default("playlist"),
  presetId: text("preset_id"),
  playlistId: text("playlist_id"),
  /** once | daily | weekly */
  repeat: text("repeat").notNull().default("once"),
  /** YYYY-MM-DD — required when repeat is once. */
  date: text("date"),
  /** Weekday list (Sun=0) — used when repeat is weekly. */
  daysJson: text("days_json").notNull().default("[]"),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  priority: integer("priority").notNull().default(0),
  timezone: text("timezone").notNull().default("UTC"),
  enabled: integer("enabled").notNull().default(1),
  createdBy: text("created_by").notNull().default("admin"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const configParams = sqliteTable(
  "config_params",
  {
    pluginId: text("plugin_id").notNull(),
    name: text("name").notNull(),
    valueJson: text("value_json").notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.pluginId, t.name] }),
  }),
);

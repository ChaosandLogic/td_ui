import { sqliteTable, text, integer, primaryKey } from "drizzle-orm/sqlite-core";

export const presets = sqliteTable("presets", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  activeSource: text("active_source"),
  paramsJson: text("params_json").notNull().default("[]"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const schedules = sqliteTable("schedules", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  presetId: text("preset_id").notNull(),
  daysJson: text("days_json").notNull(),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  priority: integer("priority").notNull().default(0),
  timezone: text("timezone").notNull().default("UTC"),
  enabled: integer("enabled").notNull().default(1),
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

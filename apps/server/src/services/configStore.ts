import { eq } from "drizzle-orm";
import type { ParamValue } from "@handoff/shared";
import type { Db } from "../db/index.js";
import { schema } from "../db/index.js";
import type { OscSender } from "../td/osc.js";
import type { Registry } from "../registry.js";

export class ConfigStore {
  constructor(private db: Db) {}

  save(pluginId: string, name: string, value: ParamValue) {
    const valueJson = JSON.stringify(value);
    this.db
      .insert(schema.configParams)
      .values({ pluginId, name, valueJson })
      .onConflictDoUpdate({
        target: [schema.configParams.pluginId, schema.configParams.name],
        set: { valueJson },
      })
      .run();
  }

  list(): Array<{ pluginId: string; name: string; value: ParamValue }> {
    return this.db
      .select()
      .from(schema.configParams)
      .all()
      .map((row) => ({
        pluginId: row.pluginId,
        name: row.name,
        value: JSON.parse(row.valueJson) as ParamValue,
      }));
  }

  async reapplyConfig(osc: OscSender, registry: Registry) {
    for (const row of this.list()) {
      const param = registry.findParam(row.pluginId, row.name);
      if (!param || param.page !== "Config") continue;
      registry.setParam(row.pluginId, row.name, row.value, false);
      osc.sendParam(row.pluginId, row.name, row.value);
    }
  }

  clearPlugin(pluginId: string) {
    this.db
      .delete(schema.configParams)
      .where(eq(schema.configParams.pluginId, pluginId))
      .run();
  }
}

import { eq } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { schema } from "../db/index.js";

export class SettingsService {
  constructor(private db: Db) {}

  get(key: string): string | null {
    const row = this.db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, key))
      .get();
    return row?.value ?? null;
  }

  set(key: string, value: string) {
    this.db
      .insert(schema.settings)
      .values({ key, value })
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: { value },
      })
      .run();
  }
}

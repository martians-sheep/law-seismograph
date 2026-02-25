import type { Client } from "@libsql/client/web";

export class KvRepository {
  constructor(private db: Client) {}

  async get(key: string): Promise<string | null> {
    const result = await this.db.execute({
      sql: "SELECT value FROM kv WHERE key = ?",
      args: [key],
    });
    return result.rows.length > 0
      ? (result.rows[0]["value"] as string)
      : null;
  }

  async set(key: string, value: string): Promise<void> {
    await this.db.execute({
      sql: "INSERT INTO kv (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')",
      args: [key, value],
    });
  }
}

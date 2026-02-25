import type { Client } from "@libsql/client/web";
import type { EventRow, NewEvent } from "../db/schema";

export class EventRepository {
  constructor(private db: Client) {}

  async findMany(params: {
    from?: string;
    to?: string;
    notified?: "0" | "1";
    limit: number;
    cursor?: { eventDate: string; id: number };
  }): Promise<{ events: EventRow[]; hasMore: boolean }> {
    const conditions: string[] = [];
    const args: (string | number)[] = [];

    if (params.from) {
      conditions.push("event_date >= ?");
      args.push(params.from);
    }
    if (params.to) {
      conditions.push("event_date <= ?");
      args.push(params.to);
    }
    if (params.notified === "0") {
      conditions.push("notified_at IS NULL");
    } else if (params.notified === "1") {
      conditions.push("notified_at IS NOT NULL");
    }
    if (params.cursor) {
      conditions.push(
        "(event_date < ? OR (event_date = ? AND id < ?))",
      );
      args.push(
        params.cursor.eventDate,
        params.cursor.eventDate,
        params.cursor.id,
      );
    }

    const where =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const sql = `SELECT * FROM law_update_events ${where} ORDER BY event_date DESC, id DESC LIMIT ?`;
    args.push(params.limit + 1);

    const result = await this.db.execute({ sql, args });
    const hasMore = result.rows.length > params.limit;
    const rows = hasMore
      ? result.rows.slice(0, params.limit)
      : result.rows;

    return {
      events: rows.map((row) => this.mapRow(row)),
      hasMore,
    };
  }

  async findById(id: number): Promise<EventRow | null> {
    const result = await this.db.execute({
      sql: "SELECT * FROM law_update_events WHERE id = ?",
      args: [id],
    });
    return result.rows.length > 0 ? this.mapRow(result.rows[0]) : null;
  }

  async upsertMany(events: NewEvent[]): Promise<number> {
    if (events.length === 0) return 0;

    const stmts = events.map((e) => ({
      sql: "INSERT OR IGNORE INTO law_update_events (dedupe_key, law_id, law_title, event_date, event_type, raw_json, fetch_run_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
      args: [
        e.dedupe_key,
        e.law_id,
        e.law_title,
        e.event_date,
        e.event_type,
        e.raw_json,
        e.fetch_run_id,
      ],
    }));

    const results = await this.db.batch(stmts);
    return results.reduce((sum, r) => sum + r.rowsAffected, 0);
  }

  async markNotified(id: number): Promise<boolean> {
    const result = await this.db.execute({
      sql: "UPDATE law_update_events SET notified_at = datetime('now') WHERE id = ? AND notified_at IS NULL",
      args: [id],
    });
    return result.rowsAffected > 0;
  }

  async findUnnotified(limit: number): Promise<EventRow[]> {
    const result = await this.db.execute({
      sql: "SELECT * FROM law_update_events WHERE notified_at IS NULL ORDER BY event_date ASC, id ASC LIMIT ?",
      args: [limit],
    });
    return result.rows.map((row) => this.mapRow(row));
  }

  async markNotifiedBatch(ids: number[]): Promise<void> {
    if (ids.length === 0) return;

    const stmts = ids.map((id) => ({
      sql: "UPDATE law_update_events SET notified_at = datetime('now') WHERE id = ? AND notified_at IS NULL",
      args: [id],
    }));

    await this.db.batch(stmts);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private mapRow(row: any): EventRow {
    return {
      id: Number(row["id"]),
      dedupe_key: row["dedupe_key"] as string,
      law_id: row["law_id"] as string,
      law_title: row["law_title"] as string,
      event_date: row["event_date"] as string,
      event_type: (row["event_type"] as string) ?? null,
      notified_at: (row["notified_at"] as string) ?? null,
      raw_json: (row["raw_json"] as string) ?? null,
      fetch_run_id:
        row["fetch_run_id"] != null ? Number(row["fetch_run_id"]) : null,
      created_at: row["created_at"] as string,
    };
  }
}

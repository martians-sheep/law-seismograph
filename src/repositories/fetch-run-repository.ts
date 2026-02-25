import type { Client } from "@libsql/client/web";

export class FetchRunRepository {
  constructor(private db: Client) {}

  async create(params: {
    dateFrom: string;
    dateTo: string;
  }): Promise<{ id: number }> {
    const result = await this.db.execute({
      sql: "INSERT INTO fetch_runs (started_at, status, date_from, date_to) VALUES (datetime('now'), 'running', ?, ?)",
      args: [params.dateFrom, params.dateTo],
    });
    return { id: Number(result.lastInsertRowid) };
  }

  async markSuccess(id: number, eventsCount: number): Promise<void> {
    await this.db.execute({
      sql: "UPDATE fetch_runs SET status = 'success', finished_at = datetime('now'), events_count = ? WHERE id = ?",
      args: [eventsCount, id],
    });
  }

  async markFailed(id: number, errorMessage: string): Promise<void> {
    await this.db.execute({
      sql: "UPDATE fetch_runs SET status = 'failed', finished_at = datetime('now'), error_message = ? WHERE id = ?",
      args: [errorMessage, id],
    });
  }

  async markPartial(
    id: number,
    eventsCount: number,
    errorMessage: string,
  ): Promise<void> {
    await this.db.execute({
      sql: "UPDATE fetch_runs SET status = 'partial', finished_at = datetime('now'), events_count = ?, error_message = ? WHERE id = ?",
      args: [eventsCount, errorMessage, id],
    });
  }
}

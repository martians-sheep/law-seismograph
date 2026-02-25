import { describe, it, expect, beforeEach } from "vitest";
import { EventRepository } from "../../src/repositories/event-repository";
import {
  createMockClient,
  makeResultSet,
  makeEventRow,
  type MockClient,
} from "../helpers/test-db";

describe("EventRepository", () => {
  let db: MockClient;
  let repo: EventRepository;

  beforeEach(() => {
    db = createMockClient();
    repo = new EventRepository(db);
  });

  describe("findMany", () => {
    it("should query without filters", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rows: [makeEventRow()] }),
      );

      const result = await repo.findMany({ limit: 10 });

      expect(result.events).toHaveLength(1);
      expect(result.hasMore).toBe(false);
      expect(db.execute).toHaveBeenCalledWith({
        sql: expect.stringContaining(
          "ORDER BY event_date DESC, id DESC LIMIT ?",
        ),
        args: [11],
      });
    });

    it("should apply from/to filters", async () => {
      db.execute.mockResolvedValueOnce(makeResultSet());

      await repo.findMany({
        from: "20240101",
        to: "20240131",
        limit: 10,
      });

      const call = db.execute.mock.calls[0][0] as {
        sql: string;
        args: unknown[];
      };
      expect(call.sql).toContain("event_date >= ?");
      expect(call.sql).toContain("event_date <= ?");
      expect(call.args).toEqual(["20240101", "20240131", 11]);
    });

    it("should filter by notified=0 (unnotified)", async () => {
      db.execute.mockResolvedValueOnce(makeResultSet());

      await repo.findMany({ notified: "0", limit: 10 });

      const call = db.execute.mock.calls[0][0] as { sql: string };
      expect(call.sql).toContain("notified_at IS NULL");
    });

    it("should filter by notified=1 (notified)", async () => {
      db.execute.mockResolvedValueOnce(makeResultSet());

      await repo.findMany({ notified: "1", limit: 10 });

      const call = db.execute.mock.calls[0][0] as { sql: string };
      expect(call.sql).toContain("notified_at IS NOT NULL");
    });

    it("should apply cursor pagination", async () => {
      db.execute.mockResolvedValueOnce(makeResultSet());

      await repo.findMany({
        limit: 10,
        cursor: { eventDate: "20240115", id: 5 },
      });

      const call = db.execute.mock.calls[0][0] as {
        sql: string;
        args: unknown[];
      };
      expect(call.sql).toContain(
        "(event_date < ? OR (event_date = ? AND id < ?))",
      );
      expect(call.args).toEqual(["20240115", "20240115", 5, 11]);
    });

    it("should return hasMore=true when results exceed limit", async () => {
      const rows = Array.from({ length: 11 }, (_, i) =>
        makeEventRow({ id: 11 - i }),
      );
      db.execute.mockResolvedValueOnce(makeResultSet({ rows }));

      const result = await repo.findMany({ limit: 10 });

      expect(result.events).toHaveLength(10);
      expect(result.hasMore).toBe(true);
    });

    it("should return hasMore=false when results are within limit", async () => {
      const rows = Array.from({ length: 5 }, (_, i) =>
        makeEventRow({ id: 5 - i }),
      );
      db.execute.mockResolvedValueOnce(makeResultSet({ rows }));

      const result = await repo.findMany({ limit: 10 });

      expect(result.events).toHaveLength(5);
      expect(result.hasMore).toBe(false);
    });

    it("should return hasMore=false when results exactly match limit", async () => {
      const rows = Array.from({ length: 10 }, (_, i) =>
        makeEventRow({ id: 10 - i }),
      );
      db.execute.mockResolvedValueOnce(makeResultSet({ rows }));

      const result = await repo.findMany({ limit: 10 });

      expect(result.events).toHaveLength(10);
      expect(result.hasMore).toBe(false);
    });

    it("should combine all filters with cursor", async () => {
      db.execute.mockResolvedValueOnce(makeResultSet());

      await repo.findMany({
        from: "20240101",
        to: "20240131",
        notified: "0",
        limit: 5,
        cursor: { eventDate: "20240115", id: 3 },
      });

      const call = db.execute.mock.calls[0][0] as {
        sql: string;
        args: unknown[];
      };
      expect(call.sql).toContain("event_date >= ?");
      expect(call.sql).toContain("event_date <= ?");
      expect(call.sql).toContain("notified_at IS NULL");
      expect(call.sql).toContain(
        "(event_date < ? OR (event_date = ? AND id < ?))",
      );
      expect(call.args).toEqual([
        "20240101",
        "20240131",
        "20240115",
        "20240115",
        3,
        6,
      ]);
    });
  });

  describe("findById", () => {
    it("should return event when found", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rows: [makeEventRow({ id: 42 })] }),
      );

      const result = await repo.findById(42);

      expect(result).not.toBeNull();
      expect(result!.id).toBe(42);
      expect(db.execute).toHaveBeenCalledWith({
        sql: "SELECT * FROM law_update_events WHERE id = ?",
        args: [42],
      });
    });

    it("should return null when not found", async () => {
      db.execute.mockResolvedValueOnce(makeResultSet());

      const result = await repo.findById(999);

      expect(result).toBeNull();
    });

    it("should correctly map all fields", async () => {
      const row = makeEventRow({
        id: 1,
        dedupe_key: "dk-1",
        law_id: "law-001",
        law_title: "民法改正",
        event_date: "20240315",
        event_type: "amendment",
        notified_at: "2024-03-16 10:00:00",
        raw_json: '{"detail":"test"}',
        fetch_run_id: 5,
        created_at: "2024-03-15 00:00:00",
      });
      db.execute.mockResolvedValueOnce(makeResultSet({ rows: [row] }));

      const result = await repo.findById(1);

      expect(result).toEqual({
        id: 1,
        dedupe_key: "dk-1",
        law_id: "law-001",
        law_title: "民法改正",
        event_date: "20240315",
        event_type: "amendment",
        notified_at: "2024-03-16 10:00:00",
        raw_json: '{"detail":"test"}',
        fetch_run_id: 5,
        created_at: "2024-03-15 00:00:00",
      });
    });
  });

  describe("upsertMany", () => {
    it("should batch insert events", async () => {
      const events = [
        {
          dedupe_key: "key-1",
          law_id: "law-001",
          law_title: "法律1",
          event_date: "20240101",
          event_type: "amendment" as string | null,
          raw_json: null as string | null,
          fetch_run_id: 1,
        },
        {
          dedupe_key: "key-2",
          law_id: "law-002",
          law_title: "法律2",
          event_date: "20240102",
          event_type: null as string | null,
          raw_json: '{"test": true}',
          fetch_run_id: 1,
        },
      ];

      db.batch.mockResolvedValueOnce([
        makeResultSet({ rowsAffected: 1 }),
        makeResultSet({ rowsAffected: 1 }),
      ]);

      const count = await repo.upsertMany(events);

      expect(count).toBe(2);
      expect(db.batch).toHaveBeenCalledTimes(1);
      const stmts = db.batch.mock.calls[0][0] as { sql: string }[];
      expect(stmts).toHaveLength(2);
      expect(stmts[0].sql).toContain("INSERT OR IGNORE");
    });

    it("should skip duplicates (rowsAffected=0)", async () => {
      const events = [
        {
          dedupe_key: "key-1",
          law_id: "law-001",
          law_title: "法律1",
          event_date: "20240101",
          event_type: null as string | null,
          raw_json: null as string | null,
          fetch_run_id: 1,
        },
      ];

      db.batch.mockResolvedValueOnce([
        makeResultSet({ rowsAffected: 0 }),
      ]);

      const count = await repo.upsertMany(events);

      expect(count).toBe(0);
    });

    it("should return 0 for empty array", async () => {
      const count = await repo.upsertMany([]);

      expect(count).toBe(0);
      expect(db.batch).not.toHaveBeenCalled();
    });

    it("should pass correct args for each event", async () => {
      const events = [
        {
          dedupe_key: "key-1",
          law_id: "law-001",
          law_title: "テスト",
          event_date: "20240101",
          event_type: "new" as string | null,
          raw_json: '{"a":1}',
          fetch_run_id: 10,
        },
      ];

      db.batch.mockResolvedValueOnce([
        makeResultSet({ rowsAffected: 1 }),
      ]);

      await repo.upsertMany(events);

      const stmts = db.batch.mock.calls[0][0] as {
        sql: string;
        args: unknown[];
      }[];
      expect(stmts[0].args).toEqual([
        "key-1",
        "law-001",
        "テスト",
        "20240101",
        "new",
        '{"a":1}',
        10,
      ]);
    });
  });

  describe("markNotified", () => {
    it("should return true when successfully marked", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rowsAffected: 1 }),
      );

      const result = await repo.markNotified(1);

      expect(result).toBe(true);
      expect(db.execute).toHaveBeenCalledWith({
        sql: expect.stringContaining(
          "UPDATE law_update_events SET notified_at",
        ),
        args: [1],
      });
    });

    it("should return false when already notified", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rowsAffected: 0 }),
      );

      const result = await repo.markNotified(1);

      expect(result).toBe(false);
    });

    it("should return false when id does not exist", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rowsAffected: 0 }),
      );

      const result = await repo.markNotified(999);

      expect(result).toBe(false);
    });

    it("should include notified_at IS NULL condition", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rowsAffected: 1 }),
      );

      await repo.markNotified(5);

      const call = db.execute.mock.calls[0][0] as { sql: string };
      expect(call.sql).toContain("notified_at IS NULL");
    });
  });

  describe("findUnnotified", () => {
    it("should return unnotified events ordered by date asc", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({
          rows: [
            makeEventRow({ id: 1, event_date: "20240101" }),
            makeEventRow({ id: 2, event_date: "20240102" }),
          ],
        }),
      );

      const result = await repo.findUnnotified(10);

      expect(result).toHaveLength(2);
      expect(db.execute).toHaveBeenCalledWith({
        sql: expect.stringContaining("notified_at IS NULL"),
        args: [10],
      });
    });

    it("should respect limit", async () => {
      db.execute.mockResolvedValueOnce(makeResultSet());

      await repo.findUnnotified(5);

      const call = db.execute.mock.calls[0][0] as {
        sql: string;
        args: unknown[];
      };
      expect(call.sql).toContain("LIMIT ?");
      expect(call.args).toEqual([5]);
    });

    it("should order by event_date ASC, id ASC", async () => {
      db.execute.mockResolvedValueOnce(makeResultSet());

      await repo.findUnnotified(10);

      const call = db.execute.mock.calls[0][0] as { sql: string };
      expect(call.sql).toContain("ORDER BY event_date ASC, id ASC");
    });
  });

  describe("markNotifiedBatch", () => {
    it("should batch update multiple events", async () => {
      db.batch.mockResolvedValueOnce([
        makeResultSet({ rowsAffected: 1 }),
        makeResultSet({ rowsAffected: 1 }),
        makeResultSet({ rowsAffected: 1 }),
      ]);

      await repo.markNotifiedBatch([1, 2, 3]);

      expect(db.batch).toHaveBeenCalledTimes(1);
      const stmts = db.batch.mock.calls[0][0] as {
        sql: string;
        args: unknown[];
      }[];
      expect(stmts).toHaveLength(3);
      expect(stmts[0].args).toEqual([1]);
      expect(stmts[1].args).toEqual([2]);
      expect(stmts[2].args).toEqual([3]);
    });

    it("should handle empty array without calling batch", async () => {
      await repo.markNotifiedBatch([]);

      expect(db.batch).not.toHaveBeenCalled();
    });

    it("should use UPDATE with notified_at IS NULL condition", async () => {
      db.batch.mockResolvedValueOnce([
        makeResultSet({ rowsAffected: 1 }),
      ]);

      await repo.markNotifiedBatch([1]);

      const stmts = db.batch.mock.calls[0][0] as { sql: string }[];
      expect(stmts[0].sql).toContain("notified_at IS NULL");
    });
  });
});

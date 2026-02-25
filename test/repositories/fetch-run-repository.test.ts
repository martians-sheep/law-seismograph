import { describe, it, expect, beforeEach } from "vitest";
import { FetchRunRepository } from "../../src/repositories/fetch-run-repository";
import { createMockClient, makeResultSet, type MockClient } from "../helpers/test-db";

describe("FetchRunRepository", () => {
  let db: MockClient;
  let repo: FetchRunRepository;

  beforeEach(() => {
    db = createMockClient();
    repo = new FetchRunRepository(db);
  });

  describe("create", () => {
    it("should insert a new fetch run and return id", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ lastInsertRowid: BigInt(42) }),
      );

      const result = await repo.create({
        dateFrom: "20240101",
        dateTo: "20240131",
      });

      expect(result).toEqual({ id: 42 });
      expect(db.execute).toHaveBeenCalledWith({
        sql: expect.stringContaining("INSERT INTO fetch_runs"),
        args: ["20240101", "20240131"],
      });
    });

    it("should set initial status to running", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ lastInsertRowid: BigInt(1) }),
      );

      await repo.create({ dateFrom: "20240101", dateTo: "20240131" });

      const call = db.execute.mock.calls[0][0] as { sql: string };
      expect(call.sql).toContain("'running'");
    });

    it("should include started_at with datetime", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ lastInsertRowid: BigInt(1) }),
      );

      await repo.create({ dateFrom: "20240101", dateTo: "20240131" });

      const call = db.execute.mock.calls[0][0] as { sql: string };
      expect(call.sql).toContain("datetime('now')");
    });
  });

  describe("markSuccess", () => {
    it("should update status to success with events count", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rowsAffected: 1 }),
      );

      await repo.markSuccess(42, 10);

      expect(db.execute).toHaveBeenCalledWith({
        sql: expect.stringContaining("status = 'success'"),
        args: [10, 42],
      });
    });

    it("should set finished_at", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rowsAffected: 1 }),
      );

      await repo.markSuccess(1, 5);

      const call = db.execute.mock.calls[0][0] as { sql: string };
      expect(call.sql).toContain("finished_at = datetime('now')");
    });
  });

  describe("markFailed", () => {
    it("should update status to failed with error message", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rowsAffected: 1 }),
      );

      await repo.markFailed(42, "Connection timeout");

      expect(db.execute).toHaveBeenCalledWith({
        sql: expect.stringContaining("status = 'failed'"),
        args: ["Connection timeout", 42],
      });
    });

    it("should set finished_at and error_message", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rowsAffected: 1 }),
      );

      await repo.markFailed(1, "API error");

      const call = db.execute.mock.calls[0][0] as { sql: string };
      expect(call.sql).toContain("finished_at = datetime('now')");
      expect(call.sql).toContain("error_message = ?");
    });
  });

  describe("markPartial", () => {
    it("should update status to partial with count and error", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rowsAffected: 1 }),
      );

      await repo.markPartial(42, 5, "Partial failure");

      expect(db.execute).toHaveBeenCalledWith({
        sql: expect.stringContaining("status = 'partial'"),
        args: [5, "Partial failure", 42],
      });
    });

    it("should set events_count, error_message, and finished_at", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rowsAffected: 1 }),
      );

      await repo.markPartial(1, 3, "Timeout");

      const call = db.execute.mock.calls[0][0] as { sql: string };
      expect(call.sql).toContain("events_count = ?");
      expect(call.sql).toContain("error_message = ?");
      expect(call.sql).toContain("finished_at = datetime('now')");
    });
  });

  describe("create → markSuccess flow", () => {
    it("should create and then mark as success", async () => {
      db.execute
        .mockResolvedValueOnce(
          makeResultSet({ lastInsertRowid: BigInt(1) }),
        )
        .mockResolvedValueOnce(makeResultSet({ rowsAffected: 1 }));

      const { id } = await repo.create({
        dateFrom: "20240101",
        dateTo: "20240131",
      });
      await repo.markSuccess(id, 15);

      expect(db.execute).toHaveBeenCalledTimes(2);
    });
  });

  describe("create → markFailed flow", () => {
    it("should create and then mark as failed", async () => {
      db.execute
        .mockResolvedValueOnce(
          makeResultSet({ lastInsertRowid: BigInt(2) }),
        )
        .mockResolvedValueOnce(makeResultSet({ rowsAffected: 1 }));

      const { id } = await repo.create({
        dateFrom: "20240201",
        dateTo: "20240228",
      });
      await repo.markFailed(id, "API error");

      expect(db.execute).toHaveBeenCalledTimes(2);
      expect(db.execute).toHaveBeenLastCalledWith({
        sql: expect.stringContaining("status = 'failed'"),
        args: ["API error", 2],
      });
    });
  });

  describe("create → markPartial flow", () => {
    it("should create and then mark as partial", async () => {
      db.execute
        .mockResolvedValueOnce(
          makeResultSet({ lastInsertRowid: BigInt(3) }),
        )
        .mockResolvedValueOnce(makeResultSet({ rowsAffected: 1 }));

      const { id } = await repo.create({
        dateFrom: "20240301",
        dateTo: "20240331",
      });
      await repo.markPartial(id, 3, "Timeout on some records");

      expect(db.execute).toHaveBeenCalledTimes(2);
      expect(db.execute).toHaveBeenLastCalledWith({
        sql: expect.stringContaining("status = 'partial'"),
        args: [3, "Timeout on some records", 3],
      });
    });
  });
});

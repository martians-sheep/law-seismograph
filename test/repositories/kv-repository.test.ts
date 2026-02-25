import { describe, it, expect, beforeEach } from "vitest";
import { KvRepository } from "../../src/repositories/kv-repository";
import { createMockClient, makeResultSet, type MockClient } from "../helpers/test-db";

describe("KvRepository", () => {
  let db: MockClient;
  let repo: KvRepository;

  beforeEach(() => {
    db = createMockClient();
    repo = new KvRepository(db);
  });

  describe("get", () => {
    it("should return value when key exists", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rows: [{ value: "2024-01-01" }] }),
      );

      const result = await repo.get("last_success_date");

      expect(result).toBe("2024-01-01");
      expect(db.execute).toHaveBeenCalledWith({
        sql: "SELECT value FROM kv WHERE key = ?",
        args: ["last_success_date"],
      });
    });

    it("should return null when key does not exist", async () => {
      db.execute.mockResolvedValueOnce(makeResultSet());

      const result = await repo.get("nonexistent");

      expect(result).toBeNull();
    });

    it("should handle different key types", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rows: [{ value: "some-config-value" }] }),
      );

      const result = await repo.get("config:feature_flag");

      expect(result).toBe("some-config-value");
      expect(db.execute).toHaveBeenCalledWith({
        sql: "SELECT value FROM kv WHERE key = ?",
        args: ["config:feature_flag"],
      });
    });
  });

  describe("set", () => {
    it("should insert new key-value pair", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rowsAffected: 1 }),
      );

      await repo.set("last_success_date", "2024-01-01");

      expect(db.execute).toHaveBeenCalledWith({
        sql: expect.stringContaining("INSERT INTO kv"),
        args: ["last_success_date", "2024-01-01"],
      });
    });

    it("should use ON CONFLICT for upsert", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rowsAffected: 1 }),
      );

      await repo.set("last_success_date", "2024-01-02");

      const call = db.execute.mock.calls[0][0] as { sql: string };
      expect(call.sql).toContain(
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      );
    });

    it("should include updated_at in the SQL", async () => {
      db.execute.mockResolvedValueOnce(
        makeResultSet({ rowsAffected: 1 }),
      );

      await repo.set("key", "value");

      const call = db.execute.mock.calls[0][0] as { sql: string };
      expect(call.sql).toContain("updated_at");
      expect(call.sql).toContain("datetime('now')");
    });
  });
});

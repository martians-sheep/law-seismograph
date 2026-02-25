import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("../../src/db/client", () => ({
  createDb: vi.fn(),
}));

import { Hono } from "hono";
import { authMiddleware } from "../../src/middleware/auth";
import { errorHandler } from "../../src/middleware/error-handler";
import { eventsRoutes } from "../../src/handlers/events";
import { createDb } from "../../src/db/client";
import {
  createMockClient,
  makeEventRow,
  makeResultSet,
} from "../helpers/test-db";

const mockCreateDb = vi.mocked(createDb);

type TestEnv = {
  Bindings: {
    API_KEY: string;
    TURSO_URL: string;
    TURSO_AUTH_TOKEN: string;
    ENVIRONMENT: string;
    SLACK_WEBHOOK_URL: string;
  };
};

function createApp() {
  const app = new Hono<TestEnv>();
  app.onError(errorHandler);
  app.use("*", authMiddleware);
  app.route("/", eventsRoutes);
  return app;
}

const env = {
  API_KEY: "test-key",
  TURSO_URL: "http://localhost",
  TURSO_AUTH_TOKEN: "test-token",
  ENVIRONMENT: "test",
  SLACK_WEBHOOK_URL: "http://localhost/slack",
};

const headers = { "X-API-Key": "test-key" };

describe("GET /events", () => {
  const app = createApp();
  let mockClient: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockClient = createMockClient();
    mockCreateDb.mockReturnValue(mockClient);
  });

  it("パラメータなしで全件取得 200", async () => {
    const rows = [
      makeEventRow({ id: 1, event_date: "20260101" }),
      makeEventRow({ id: 2, event_date: "20260102" }),
    ];
    mockClient.execute.mockResolvedValue(makeResultSet({ rows }));

    const res = await app.request("/events", { headers }, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      events: Record<string, unknown>[];
      has_more: boolean;
      next_cursor: string | null;
    };
    expect(body.events).toHaveLength(2);
    expect(body.has_more).toBe(false);
    expect(body.next_cursor).toBeNull();
  });

  it("from/to 指定で範囲内のイベントのみ", async () => {
    const rows = [makeEventRow({ id: 1, event_date: "20260115" })];
    mockClient.execute.mockResolvedValue(makeResultSet({ rows }));

    const res = await app.request(
      "/events?from=20260101&to=20260131",
      { headers },
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { events: Record<string, unknown>[] };
    expect(body.events).toHaveLength(1);

    // Verify SQL args contain from/to values
    const callArgs = mockClient.execute.mock.calls[0][0] as {
      sql: string;
      args: unknown[];
    };
    expect(callArgs.args).toContain("20260101");
    expect(callArgs.args).toContain("20260131");
  });

  it("notified=0 で未通知のみ", async () => {
    const rows = [
      makeEventRow({ id: 1, notified_at: null }),
    ];
    mockClient.execute.mockResolvedValue(makeResultSet({ rows }));

    const res = await app.request(
      "/events?notified=0",
      { headers },
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { events: Record<string, unknown>[] };
    expect(body.events).toHaveLength(1);

    const callArgs = mockClient.execute.mock.calls[0][0] as { sql: string };
    expect(callArgs.sql).toContain("notified_at IS NULL");
  });

  it("notified=1 で通知済みのみ", async () => {
    const rows = [
      makeEventRow({ id: 1, notified_at: "2026-01-01 00:00:00" }),
    ];
    mockClient.execute.mockResolvedValue(makeResultSet({ rows }));

    const res = await app.request(
      "/events?notified=1",
      { headers },
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { events: Record<string, unknown>[] };
    expect(body.events).toHaveLength(1);

    const callArgs = mockClient.execute.mock.calls[0][0] as { sql: string };
    expect(callArgs.sql).toContain("notified_at IS NOT NULL");
  });

  it("limit=5 で5件取得", async () => {
    const rows = Array.from({ length: 5 }, (_, i) =>
      makeEventRow({ id: i + 1 }),
    );
    mockClient.execute.mockResolvedValue(makeResultSet({ rows }));

    const res = await app.request("/events?limit=5", { headers }, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { events: Record<string, unknown>[] };
    expect(body.events).toHaveLength(5);

    // Verify LIMIT arg is limit+1=6
    const callArgs = mockClient.execute.mock.calls[0][0] as {
      args: unknown[];
    };
    expect(callArgs.args[callArgs.args.length - 1]).toBe(6);
  });

  it("cursor 指定でカーソル以降のイベント", async () => {
    const cursor = btoa("20260110:5");
    const rows = [makeEventRow({ id: 4, event_date: "20260109" })];
    mockClient.execute.mockResolvedValue(makeResultSet({ rows }));

    const res = await app.request(
      `/events?cursor=${cursor}`,
      { headers },
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { events: Record<string, unknown>[] };
    expect(body.events).toHaveLength(1);

    const callArgs = mockClient.execute.mock.calls[0][0] as {
      sql: string;
      args: unknown[];
    };
    expect(callArgs.sql).toContain("event_date < ?");
    expect(callArgs.args).toContain("20260110");
    expect(callArgs.args).toContain(5);
  });

  it("次ページあり → has_more=true, next_cursor あり", async () => {
    // limit=2, return 3 rows (2+1 = hasMore)
    const rows = [
      makeEventRow({ id: 3, event_date: "20260103" }),
      makeEventRow({ id: 2, event_date: "20260102" }),
      makeEventRow({ id: 1, event_date: "20260101" }),
    ];
    mockClient.execute.mockResolvedValue(makeResultSet({ rows }));

    const res = await app.request("/events?limit=2", { headers }, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      events: Record<string, unknown>[];
      has_more: boolean;
      next_cursor: string | null;
    };
    expect(body.events).toHaveLength(2);
    expect(body.has_more).toBe(true);
    expect(body.next_cursor).not.toBeNull();

    // Verify cursor decodes to last returned event
    const decoded = atob(body.next_cursor!);
    expect(decoded).toBe("20260102:2");
  });

  it("最終ページ → has_more=false, next_cursor=null", async () => {
    const rows = [makeEventRow({ id: 1, event_date: "20260101" })];
    mockClient.execute.mockResolvedValue(makeResultSet({ rows }));

    const res = await app.request("/events?limit=2", { headers }, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      has_more: boolean;
      next_cursor: string | null;
    };
    expect(body.has_more).toBe(false);
    expect(body.next_cursor).toBeNull();
  });

  it("from が不正 → 400 VALIDATION_ERROR", async () => {
    const res = await app.request(
      "/events?from=invalid",
      { headers },
      env,
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: { code: string; message: string };
    };
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toContain("from");
  });

  it("limit=0 → 400 VALIDATION_ERROR", async () => {
    const res = await app.request("/events?limit=0", { headers }, env);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("limit=101 → 400 VALIDATION_ERROR", async () => {
    const res = await app.request("/events?limit=101", { headers }, env);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("cursor が不正 → 400 VALIDATION_ERROR", async () => {
    const res = await app.request(
      "/events?cursor=not-valid-base64!!!",
      { headers },
      env,
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("認証なし → 401 UNAUTHORIZED", async () => {
    const res = await app.request("/events", {}, env);
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("UNAUTHORIZED");
  });

  it("イベント0件 → events=[], has_more=false", async () => {
    mockClient.execute.mockResolvedValue(makeResultSet({ rows: [] }));

    const res = await app.request("/events", { headers }, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      events: Record<string, unknown>[];
      has_more: boolean;
      next_cursor: string | null;
    };
    expect(body.events).toEqual([]);
    expect(body.has_more).toBe(false);
    expect(body.next_cursor).toBeNull();
  });

  it("レスポンスに raw_json が含まれない", async () => {
    const rows = [
      makeEventRow({ id: 1, raw_json: '{"test": true}' }),
    ];
    mockClient.execute.mockResolvedValue(makeResultSet({ rows }));

    const res = await app.request("/events", { headers }, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      events: Record<string, unknown>[];
    };
    expect(body.events).toHaveLength(1);
    expect(body.events[0]).not.toHaveProperty("raw_json");
  });
});

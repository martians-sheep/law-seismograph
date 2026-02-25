import { describe, it, expect, vi, beforeEach } from "vitest";
import { Hono } from "hono";
import { runRoutes } from "../../src/handlers/run";
import { authMiddleware } from "../../src/middleware/auth";
import { errorHandler } from "../../src/middleware/error-handler";

// Mock dependencies
vi.mock("../../src/db/client", () => ({
  createDb: vi.fn(() => ({})),
}));

const mockExecute = vi.fn();
const mockExecuteAuto = vi.fn();

vi.mock("../../src/services/fetch-service", () => ({
  FetchService: vi.fn(() => ({
    execute: mockExecute,
    executeAuto: mockExecuteAuto,
  })),
}));

vi.mock("../../src/services/egov-client", () => ({
  EgovApiClient: vi.fn(() => ({})),
}));

vi.mock("../../src/repositories/event-repository", () => ({
  EventRepository: vi.fn(() => ({})),
}));

vi.mock("../../src/repositories/kv-repository", () => ({
  KvRepository: vi.fn(() => ({})),
}));

vi.mock("../../src/repositories/fetch-run-repository", () => ({
  FetchRunRepository: vi.fn(() => ({})),
}));

const mockNotifyExecute = vi.fn();

vi.mock("../../src/services/notify-service", () => ({
  NotifyService: vi.fn(() => ({
    execute: mockNotifyExecute,
  })),
}));

vi.mock("../../src/notifications/slack-notifier", () => ({
  SlackNotifier: vi.fn(() => ({})),
}));

type TestEnv = {
  Bindings: {
    API_KEY: string;
    TURSO_URL: string;
    TURSO_AUTH_TOKEN: string;
    SLACK_WEBHOOK_URL: string;
    ENVIRONMENT: string;
  };
};

function createApp() {
  const app = new Hono<TestEnv>();
  app.use("*", authMiddleware);
  app.route("/", runRoutes);
  app.onError(errorHandler);
  return app;
}

const env = {
  API_KEY: "test-key",
  TURSO_URL: "http://localhost",
  TURSO_AUTH_TOKEN: "token",
  SLACK_WEBHOOK_URL: "https://hooks.slack.com/test",
  ENVIRONMENT: "test",
};

const headers = {
  "X-API-Key": "test-key",
  "Content-Type": "application/json",
};

const authHeaders = { "X-API-Key": "test-key" };

describe("POST /run/fetch", () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("ボディなし → executeAuto が呼ばれる", async () => {
    mockExecuteAuto.mockResolvedValue({
      runId: 1,
      eventsCount: 5,
      dateFrom: "20240101",
      dateTo: "20240107",
      hasErrors: false,
      lastSuccessDate: "20240107",
    });

    const res = await app.request(
      "/run/fetch",
      { method: "POST", headers: authHeaders },
      env,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.run_id).toBe(1);
    expect(body.events_count).toBe(5);
    expect(body.date_from).toBe("20240101");
    expect(body.date_to).toBe("20240107");
    expect(body.has_errors).toBeUndefined();
    expect(mockExecuteAuto).toHaveBeenCalledOnce();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("from/to 指定 → execute が呼ばれる", async () => {
    mockExecute.mockResolvedValue({
      runId: 2,
      eventsCount: 3,
      dateFrom: "20240101",
      dateTo: "20240103",
      hasErrors: false,
      lastSuccessDate: "20240103",
    });

    const res = await app.request(
      "/run/fetch",
      {
        method: "POST",
        headers,
        body: JSON.stringify({ from: "20240101", to: "20240103" }),
      },
      env,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.run_id).toBe(2);
    expect(body.events_count).toBe(3);
    expect(mockExecute).toHaveBeenCalledWith("20240101", "20240103");
    expect(mockExecuteAuto).not.toHaveBeenCalled();
  });

  it("from のみ指定（to なし） → 400 VALIDATION_ERROR", async () => {
    const res = await app.request(
      "/run/fetch",
      {
        method: "POST",
        headers,
        body: JSON.stringify({ from: "20240101" }),
      },
      env,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as any;
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toContain("Both");
  });

  it("from が不正形式 → 400 VALIDATION_ERROR", async () => {
    const res = await app.request(
      "/run/fetch",
      {
        method: "POST",
        headers,
        body: JSON.stringify({ from: "2024-01-01", to: "20240103" }),
      },
      env,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as any;
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toContain("from");
  });

  it("部分成功 → 200 + has_errors=true", async () => {
    mockExecute.mockResolvedValue({
      runId: 3,
      eventsCount: 1,
      dateFrom: "20240101",
      dateTo: "20240103",
      hasErrors: true,
      lastSuccessDate: "20240101",
      errorSummary: "API failure on 20240102",
    });

    const res = await app.request(
      "/run/fetch",
      {
        method: "POST",
        headers,
        body: JSON.stringify({ from: "20240101", to: "20240103" }),
      },
      env,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.has_errors).toBe(true);
    expect(body.error_summary).toBe("API failure on 20240102");
  });

  it("認証なし → 401 UNAUTHORIZED", async () => {
    const res = await app.request(
      "/run/fetch",
      { method: "POST" },
      env,
    );

    expect(res.status).toBe(401);
    const body = (await res.json()) as any;
    expect(body.error.code).toBe("UNAUTHORIZED");
  });
});

describe("POST /run/notify", () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("未通知イベントあり → 200 + notified_count", async () => {
    mockNotifyExecute.mockResolvedValue({ notifiedCount: 5 });

    const res = await app.request(
      "/run/notify",
      { method: "POST", headers: authHeaders },
      env,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.notified_count).toBe(5);
  });

  it("未通知イベントなし → 200 + notified_count: 0", async () => {
    mockNotifyExecute.mockResolvedValue({ notifiedCount: 0 });

    const res = await app.request(
      "/run/notify",
      { method: "POST", headers: authHeaders },
      env,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.notified_count).toBe(0);
  });

  it("認証なし → 401 UNAUTHORIZED", async () => {
    const res = await app.request(
      "/run/notify",
      { method: "POST" },
      env,
    );

    expect(res.status).toBe(401);
    const body = (await res.json()) as any;
    expect(body.error.code).toBe("UNAUTHORIZED");
  });
});

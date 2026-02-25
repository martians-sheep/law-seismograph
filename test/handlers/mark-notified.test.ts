import { describe, it, expect, vi, beforeEach } from "vitest";
import { Hono } from "hono";
import { markNotifiedRoutes } from "../../src/handlers/mark-notified";
import { authMiddleware } from "../../src/middleware/auth";
import { errorHandler } from "../../src/middleware/error-handler";

// Mock dependencies
vi.mock("../../src/db/client", () => ({
  createDb: vi.fn(() => ({})),
}));

const mockFindById = vi.fn();
const mockMarkNotified = vi.fn();

vi.mock("../../src/repositories/event-repository", () => ({
  EventRepository: vi.fn(() => ({
    findById: mockFindById,
    markNotified: mockMarkNotified,
  })),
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
  app.route("/", markNotifiedRoutes);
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

const headers = { "X-API-Key": "test-key" };

describe("POST /events/:id/mark-notified", () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常: 未通知イベントを通知済みにする", async () => {
    mockFindById.mockResolvedValue({
      id: 1,
      law_id: "law-001",
      law_title: "テスト法律",
      event_date: "20240101",
      event_type: "amendment",
      notified_at: null,
      created_at: "2024-01-01 00:00:00",
    });
    mockMarkNotified.mockResolvedValue(true);

    const res = await app.request(
      "/events/1/mark-notified",
      { method: "POST", headers },
      env,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.id).toBe(1);
    expect(body.notified_at).toBeDefined();
    expect(mockFindById).toHaveBeenCalledWith(1);
    expect(mockMarkNotified).toHaveBeenCalledWith(1);
  });

  it("正常: 既に通知済みでも200（冪等）", async () => {
    mockFindById.mockResolvedValue({
      id: 2,
      law_id: "law-002",
      notified_at: "2024-01-01T00:00:00Z",
    });
    mockMarkNotified.mockResolvedValue(false); // Already notified

    const res = await app.request(
      "/events/2/mark-notified",
      { method: "POST", headers },
      env,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.id).toBe(2);
  });

  it("存在しないID → 404 NOT_FOUND", async () => {
    mockFindById.mockResolvedValue(null);

    const res = await app.request(
      "/events/999/mark-notified",
      { method: "POST", headers },
      env,
    );

    expect(res.status).toBe(404);
    const body = (await res.json()) as any;
    expect(body.error.code).toBe("NOT_FOUND");
  });

  it("IDが数値でない → 400 VALIDATION_ERROR", async () => {
    const res = await app.request(
      "/events/abc/mark-notified",
      { method: "POST", headers },
      env,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as any;
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toContain("positive integer");
  });

  it("IDが負数 → 400 VALIDATION_ERROR", async () => {
    const res = await app.request(
      "/events/-1/mark-notified",
      { method: "POST", headers },
      env,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as any;
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("認証なし → 401 UNAUTHORIZED", async () => {
    const res = await app.request(
      "/events/1/mark-notified",
      { method: "POST" },
      env,
    );

    expect(res.status).toBe(401);
    const body = (await res.json()) as any;
    expect(body.error.code).toBe("UNAUTHORIZED");
  });
});

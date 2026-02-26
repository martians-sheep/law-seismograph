import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock all external dependencies before imports
vi.mock("../../src/db/client", () => ({
  createDb: vi.fn(() => ({})),
}));

const mockExecuteAuto = vi.fn();
vi.mock("../../src/services/fetch-service", () => ({
  FetchService: vi.fn(() => ({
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

const mockSendAlert = vi.fn();
vi.mock("../../src/notifications/slack-notifier", () => ({
  SlackNotifier: vi.fn(() => ({
    sendAlert: mockSendAlert,
  })),
}));

vi.mock("../../src/lib/logger", () => ({
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  })),
}));

import worker from "../../src/index";
import type { Env } from "../../src/types/env";

const env: Env = {
  TURSO_URL: "http://localhost:8080",
  TURSO_AUTH_TOKEN: "test-token",
  API_KEY: "test-key",
  SLACK_WEBHOOK_URL: "https://hooks.slack.com/test",
  ENVIRONMENT: "test",
};

function makeController(cron = "0 21 * * *"): ScheduledController {
  return {
    scheduledTime: Date.now(),
    cron,
    noRetry() {},
  };
}

function makeCtx(): ExecutionContext {
  return {
    waitUntil: vi.fn(),
    passThroughOnException: vi.fn(),
  } as unknown as ExecutionContext;
}

describe("Scheduled Handler Integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("fetch + notify flow completes successfully", async () => {
    mockExecuteAuto.mockResolvedValue({
      runId: 1,
      eventsCount: 5,
      dateFrom: "20260220",
      dateTo: "20260226",
      hasErrors: false,
      lastSuccessDate: "20260226",
    });
    mockNotifyExecute.mockResolvedValue({ notifiedCount: 5 });

    await worker.scheduled(makeController(), env, makeCtx());

    expect(mockExecuteAuto).toHaveBeenCalledOnce();
    expect(mockNotifyExecute).toHaveBeenCalledOnce();
    expect(mockSendAlert).not.toHaveBeenCalled();
  });

  it("sends alert on partial failure", async () => {
    mockExecuteAuto.mockResolvedValue({
      runId: 2,
      eventsCount: 3,
      dateFrom: "20260220",
      dateTo: "20260226",
      hasErrors: true,
      lastSuccessDate: "20260222",
      errorSummary: "API failure on 20260223",
    });
    mockNotifyExecute.mockResolvedValue({ notifiedCount: 3 });

    await worker.scheduled(makeController(), env, makeCtx());

    expect(mockNotifyExecute).toHaveBeenCalledOnce();
    expect(mockSendAlert).toHaveBeenCalledOnce();
    expect(mockSendAlert).toHaveBeenCalledWith(
      "Fetch partially failed: API failure on 20260223",
    );
  });

  it("handles empty results gracefully", async () => {
    mockExecuteAuto.mockResolvedValue({
      runId: 0,
      eventsCount: 0,
      dateFrom: "20260226",
      dateTo: "20260226",
      hasErrors: false,
      lastSuccessDate: "20260226",
    });
    mockNotifyExecute.mockResolvedValue({ notifiedCount: 0 });

    await worker.scheduled(makeController(), env, makeCtx());

    expect(mockExecuteAuto).toHaveBeenCalledOnce();
    expect(mockNotifyExecute).toHaveBeenCalledOnce();
    expect(mockSendAlert).not.toHaveBeenCalled();
  });

  it("catches fetch failure and sends alert", async () => {
    mockExecuteAuto.mockRejectedValue(new Error("DB connection failed"));

    await worker.scheduled(makeController(), env, makeCtx());

    // Should not throw - error is caught internally
    expect(mockNotifyExecute).not.toHaveBeenCalled();
    expect(mockSendAlert).toHaveBeenCalledWith(
      "Scheduled handler failed: DB connection failed",
    );
  });

  it("handles alert send failure without throwing", async () => {
    mockExecuteAuto.mockRejectedValue(new Error("DB down"));
    mockSendAlert.mockRejectedValue(new Error("Slack down"));

    // Should not throw even when alert fails
    await worker.scheduled(makeController(), env, makeCtx());

    expect(mockSendAlert).toHaveBeenCalled();
  });

  it("notify failure after successful fetch sends alert", async () => {
    mockExecuteAuto.mockResolvedValue({
      runId: 1,
      eventsCount: 3,
      dateFrom: "20260220",
      dateTo: "20260226",
      hasErrors: false,
      lastSuccessDate: "20260226",
    });
    mockNotifyExecute.mockRejectedValue(new Error("Slack webhook failed"));

    await worker.scheduled(makeController(), env, makeCtx());

    expect(mockSendAlert).toHaveBeenCalledWith(
      "Scheduled handler failed: Slack webhook failed",
    );
  });
});

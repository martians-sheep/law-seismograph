import { describe, it, expect, vi, beforeEach } from "vitest";
import { NotifyService } from "../../src/services/notify-service";
import type { Notifier, NotificationMessage } from "../../src/notifications/notifier";
import type { EventRepository } from "../../src/repositories/event-repository";
import type { EventRow } from "../../src/db/schema";

function makeEvent(overrides: Partial<EventRow> = {}): EventRow {
  return {
    id: 1,
    dedupe_key: "test-key",
    law_id: "law-001",
    law_title: "テスト法律",
    event_date: "20240315",
    event_type: "amendment",
    notified_at: null,
    raw_json: null,
    fetch_run_id: 1,
    created_at: "2024-01-01 00:00:00",
    ...overrides,
  };
}

function createMockNotifier(): Notifier & {
  send: ReturnType<typeof vi.fn>;
  sendAlert: ReturnType<typeof vi.fn>;
} {
  return {
    send: vi.fn().mockResolvedValue(undefined),
    sendAlert: vi.fn().mockResolvedValue(undefined),
  };
}

function createMockEventRepo(): Pick<EventRepository, "findUnnotified" | "markNotifiedBatch"> & {
  findUnnotified: ReturnType<typeof vi.fn>;
  markNotifiedBatch: ReturnType<typeof vi.fn>;
} {
  return {
    findUnnotified: vi.fn().mockResolvedValue([]),
    markNotifiedBatch: vi.fn().mockResolvedValue(undefined),
  };
}

describe("NotifyService", () => {
  let mockNotifier: ReturnType<typeof createMockNotifier>;
  let mockRepo: ReturnType<typeof createMockEventRepo>;
  let service: NotifyService;

  beforeEach(() => {
    mockNotifier = createMockNotifier();
    mockRepo = createMockEventRepo();
    service = new NotifyService(
      mockRepo as unknown as EventRepository,
      mockNotifier,
    );
  });

  it("未通知3件 → 通知 → markNotifiedBatch(3件のID)", async () => {
    const events = [
      makeEvent({ id: 10 }),
      makeEvent({ id: 20 }),
      makeEvent({ id: 30 }),
    ];
    mockRepo.findUnnotified.mockResolvedValue(events);

    const result = await service.execute();

    expect(result.notifiedCount).toBe(3);
    expect(mockNotifier.send).toHaveBeenCalledOnce();
    expect(mockRepo.markNotifiedBatch).toHaveBeenCalledWith([10, 20, 30]);
  });

  it("未通知0件 → 通知呼ばれない → notifiedCount = 0", async () => {
    mockRepo.findUnnotified.mockResolvedValue([]);

    const result = await service.execute();

    expect(result.notifiedCount).toBe(0);
    expect(mockNotifier.send).not.toHaveBeenCalled();
    expect(mockRepo.markNotifiedBatch).not.toHaveBeenCalled();
  });

  it("通知失敗 → markNotifiedBatch は呼ばれない", async () => {
    mockRepo.findUnnotified.mockResolvedValue([makeEvent({ id: 1 })]);
    mockNotifier.send.mockRejectedValue(new Error("Slack webhook failed"));

    await expect(service.execute()).rejects.toThrow("Slack webhook failed");
    expect(mockRepo.markNotifiedBatch).not.toHaveBeenCalled();
  });

  it("findUnnotified に MAX_BATCH(100) が渡される", async () => {
    mockRepo.findUnnotified.mockResolvedValue([]);

    await service.execute();

    expect(mockRepo.findUnnotified).toHaveBeenCalledWith(100);
  });

  it("notifier.send に渡されるメッセージ形式が正しい", async () => {
    const events = [
      makeEvent({ id: 1, law_title: "法律A" }),
      makeEvent({ id: 2, law_title: "法律B" }),
    ];
    mockRepo.findUnnotified.mockResolvedValue(events);

    await service.execute();

    const sentMessage: NotificationMessage = mockNotifier.send.mock.calls[0][0];
    expect(sentMessage.events).toEqual(events);
    expect(sentMessage.summary).toBe("2件の法令更新");
  });
});

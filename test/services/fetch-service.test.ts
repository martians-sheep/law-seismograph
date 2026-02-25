import { describe, it, expect, vi, beforeEach } from "vitest";
import { FetchService } from "../../src/services/fetch-service";
import type { EgovClient, EgovLawUpdate } from "../../src/types/egov";
import type { EventRepository } from "../../src/repositories/event-repository";
import type { KvRepository } from "../../src/repositories/kv-repository";
import type { FetchRunRepository } from "../../src/repositories/fetch-run-repository";
import * as dateMod from "../../src/lib/date";

// --- Mock factories ---

function createMockEgovClient(): {
  getUpdatedLaws: ReturnType<typeof vi.fn>;
} & EgovClient {
  return {
    getUpdatedLaws: vi.fn<EgovClient["getUpdatedLaws"]>(),
  };
}

function createMockEventRepo(): {
  upsertMany: ReturnType<typeof vi.fn>;
} & Pick<EventRepository, "upsertMany"> {
  return {
    upsertMany: vi.fn<EventRepository["upsertMany"]>(),
  };
}

function createMockKvRepo(): {
  get: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
} & Pick<KvRepository, "get" | "set"> {
  return {
    get: vi.fn<KvRepository["get"]>(),
    set: vi.fn<KvRepository["set"]>(),
  };
}

function createMockFetchRunRepo(): {
  create: ReturnType<typeof vi.fn>;
  markSuccess: ReturnType<typeof vi.fn>;
  markPartial: ReturnType<typeof vi.fn>;
} & Pick<FetchRunRepository, "create" | "markSuccess" | "markPartial"> {
  return {
    create: vi.fn<FetchRunRepository["create"]>(),
    markSuccess: vi.fn<FetchRunRepository["markSuccess"]>(),
    markPartial: vi.fn<FetchRunRepository["markPartial"]>(),
  };
}

function makeLawUpdate(overrides: Partial<EgovLawUpdate> = {}): EgovLawUpdate {
  return {
    lawId: "law-001",
    lawTitle: "テスト法律",
    updateType: "amendment",
    rawData: { lawId: "law-001", lawTitle: "テスト法律" },
    ...overrides,
  };
}

describe("FetchService", () => {
  let egovClient: ReturnType<typeof createMockEgovClient>;
  let eventRepo: ReturnType<typeof createMockEventRepo>;
  let kvRepo: ReturnType<typeof createMockKvRepo>;
  let fetchRunRepo: ReturnType<typeof createMockFetchRunRepo>;
  let service: FetchService;

  beforeEach(() => {
    egovClient = createMockEgovClient();
    eventRepo = createMockEventRepo();
    kvRepo = createMockKvRepo();
    fetchRunRepo = createMockFetchRunRepo();
    service = new FetchService(
      egovClient as unknown as EgovClient,
      eventRepo as unknown as EventRepository,
      kvRepo as unknown as KvRepository,
      fetchRunRepo as unknown as FetchRunRepository,
    );

    // Default: create returns id: 1
    fetchRunRepo.create.mockResolvedValue({ id: 1 });
    fetchRunRepo.markSuccess.mockResolvedValue(undefined);
    fetchRunRepo.markPartial.mockResolvedValue(undefined);
  });

  describe("execute", () => {
    it("3日分取得して全成功、eventsCount が正しい", async () => {
      egovClient.getUpdatedLaws.mockResolvedValue([
        makeLawUpdate({ lawId: "law-001" }),
      ]);
      eventRepo.upsertMany.mockResolvedValue(1);

      const result = await service.execute("20240101", "20240103");

      expect(result.runId).toBe(1);
      expect(result.eventsCount).toBe(3); // 1 event × 3 days
      expect(result.hasErrors).toBe(false);
      expect(result.lastSuccessDate).toBe("20240103");
      expect(result.dateFrom).toBe("20240101");
      expect(result.dateTo).toBe("20240103");

      expect(egovClient.getUpdatedLaws).toHaveBeenCalledTimes(3);
      expect(egovClient.getUpdatedLaws).toHaveBeenCalledWith("20240101");
      expect(egovClient.getUpdatedLaws).toHaveBeenCalledWith("20240102");
      expect(egovClient.getUpdatedLaws).toHaveBeenCalledWith("20240103");
      expect(fetchRunRepo.markSuccess).toHaveBeenCalledWith(1, 3);
    });

    it("部分成功: 2日目で失敗 → 1日目は保存、lastSuccessDate = 1日目", async () => {
      egovClient.getUpdatedLaws
        .mockResolvedValueOnce([makeLawUpdate()])
        .mockRejectedValueOnce(new Error("API failure"));
      eventRepo.upsertMany.mockResolvedValue(1);

      const result = await service.execute("20240101", "20240103");

      expect(result.runId).toBe(1);
      expect(result.eventsCount).toBe(1);
      expect(result.hasErrors).toBe(true);
      expect(result.lastSuccessDate).toBe("20240101");
      expect(result.errorSummary).toBe("API failure");
      expect(fetchRunRepo.markPartial).toHaveBeenCalledWith(
        1,
        1,
        "API failure",
      );
      // Should not call markSuccess
      expect(fetchRunRepo.markSuccess).not.toHaveBeenCalled();
    });

    it("空データ: e-Gov API が空配列を返す → 正常終了", async () => {
      egovClient.getUpdatedLaws.mockResolvedValue([]);
      eventRepo.upsertMany.mockResolvedValue(0);

      const result = await service.execute("20240101", "20240101");

      expect(result.eventsCount).toBe(0);
      expect(result.hasErrors).toBe(false);
      expect(result.lastSuccessDate).toBe("20240101");
      expect(fetchRunRepo.markSuccess).toHaveBeenCalledWith(1, 0);
    });

    it("重複: upsertMany が重複をスキップ → eventsCount は新規分のみ", async () => {
      egovClient.getUpdatedLaws.mockResolvedValue([
        makeLawUpdate({ lawId: "law-001" }),
        makeLawUpdate({ lawId: "law-002" }),
      ]);
      // First day: 2 new, second day: 1 new (1 duplicate skipped)
      eventRepo.upsertMany
        .mockResolvedValueOnce(2)
        .mockResolvedValueOnce(1);

      const result = await service.execute("20240101", "20240102");

      expect(result.eventsCount).toBe(3); // 2 + 1
      expect(result.hasErrors).toBe(false);
    });

    it("fetch_runs に実行ログを記録する", async () => {
      egovClient.getUpdatedLaws.mockResolvedValue([]);
      eventRepo.upsertMany.mockResolvedValue(0);

      await service.execute("20240101", "20240103");

      expect(fetchRunRepo.create).toHaveBeenCalledWith({
        dateFrom: "20240101",
        dateTo: "20240103",
      });
    });

    it("toNewEvent が正しい dedupe_key を生成する", async () => {
      egovClient.getUpdatedLaws.mockResolvedValue([
        makeLawUpdate({
          lawId: "law-abc",
          lawTitle: "テスト法",
          updateType: "amendment",
          rawData: { detail: "test" },
        }),
      ]);
      eventRepo.upsertMany.mockResolvedValue(1);

      await service.execute("20240315", "20240315");

      const events = eventRepo.upsertMany.mock.calls[0][0];
      expect(events).toHaveLength(1);
      expect(events[0]).toEqual({
        dedupe_key: "20240315:law-abc:amendment",
        law_id: "law-abc",
        law_title: "テスト法",
        event_date: "20240315",
        event_type: "amendment",
        raw_json: '{"detail":"test"}',
        fetch_run_id: 1,
      });
    });

    it("1日目失敗 → lastSuccessDate が null", async () => {
      egovClient.getUpdatedLaws.mockRejectedValueOnce(new Error("fail"));

      const result = await service.execute("20240101", "20240103");

      expect(result.lastSuccessDate).toBeNull();
      expect(result.hasErrors).toBe(true);
      expect(result.eventsCount).toBe(0);
    });
  });

  describe("executeAuto", () => {
    it("last_success_date がない → デフォルト7日前から", async () => {
      const todayStr = dateMod.today();
      const defaultStart = dateMod.getDefaultStartDate();

      kvRepo.get.mockResolvedValue(null);
      egovClient.getUpdatedLaws.mockResolvedValue([]);
      eventRepo.upsertMany.mockResolvedValue(0);
      kvRepo.set.mockResolvedValue(undefined);

      const result = await service.executeAuto();

      expect(kvRepo.get).toHaveBeenCalledWith("last_success_date");
      expect(result.dateFrom).toBe(defaultStart);
      expect(result.dateTo).toBe(todayStr);
      expect(result.hasErrors).toBe(false);
    });

    it("last_success_date が today → 取得不要", async () => {
      const todayStr = dateMod.today();
      kvRepo.get.mockResolvedValue(todayStr);

      const result = await service.executeAuto();

      expect(result.runId).toBe(0);
      expect(result.eventsCount).toBe(0);
      expect(result.hasErrors).toBe(false);
      // Should not create a run
      expect(fetchRunRepo.create).not.toHaveBeenCalled();
      // Should not update kv
      expect(kvRepo.set).not.toHaveBeenCalled();
    });

    it("成功時に last_success_date を更新する", async () => {
      const todayStr = dateMod.today();
      const yesterday = dateMod.addDays(todayStr, -1);
      // last_success_date = 2 days ago → fetch yesterday + today
      const twoDaysAgo = dateMod.addDays(todayStr, -2);

      kvRepo.get.mockResolvedValue(twoDaysAgo);
      egovClient.getUpdatedLaws.mockResolvedValue([]);
      eventRepo.upsertMany.mockResolvedValue(0);
      kvRepo.set.mockResolvedValue(undefined);

      const result = await service.executeAuto();

      expect(result.dateFrom).toBe(yesterday);
      expect(result.dateTo).toBe(todayStr);
      expect(kvRepo.set).toHaveBeenCalledWith("last_success_date", todayStr);
    });

    it("3ヶ月制限 → 89日前に自動調整", async () => {
      const todayStr = dateMod.today();
      // 200 days ago
      const longAgo = dateMod.addDays(todayStr, -200);

      kvRepo.get.mockResolvedValue(longAgo);
      egovClient.getUpdatedLaws.mockResolvedValue([]);
      eventRepo.upsertMany.mockResolvedValue(0);
      kvRepo.set.mockResolvedValue(undefined);

      const result = await service.executeAuto();

      // Should be clamped to 89 days ago
      const expected89 = dateMod.addDays(todayStr, -89);
      expect(result.dateFrom).toBe(expected89);
      expect(result.wasClamped).toBe(true);
    });

    it("3ヶ月以内 → wasClamped が false", async () => {
      const todayStr = dateMod.today();
      const threeDaysAgo = dateMod.addDays(todayStr, -3);

      kvRepo.get.mockResolvedValue(threeDaysAgo);
      egovClient.getUpdatedLaws.mockResolvedValue([]);
      eventRepo.upsertMany.mockResolvedValue(0);
      kvRepo.set.mockResolvedValue(undefined);

      const result = await service.executeAuto();

      expect(result.wasClamped).toBe(false);
    });

    it("部分失敗時も last_success_date が更新される", async () => {
      const todayStr = dateMod.today();
      const twoDaysAgo = dateMod.addDays(todayStr, -2);
      const yesterday = dateMod.addDays(todayStr, -1);

      kvRepo.get.mockResolvedValue(twoDaysAgo);
      // First date succeeds, second fails
      egovClient.getUpdatedLaws
        .mockResolvedValueOnce([makeLawUpdate()])
        .mockRejectedValueOnce(new Error("fail"));
      eventRepo.upsertMany.mockResolvedValue(1);
      kvRepo.set.mockResolvedValue(undefined);

      const result = await service.executeAuto();

      expect(result.hasErrors).toBe(true);
      expect(result.lastSuccessDate).toBe(yesterday);
      expect(kvRepo.set).toHaveBeenCalledWith(
        "last_success_date",
        yesterday,
      );
    });
  });
});

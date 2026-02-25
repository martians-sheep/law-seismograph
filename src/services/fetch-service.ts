import type { EgovClient, EgovLawUpdate } from "../types/egov";
import type { EventRepository } from "../repositories/event-repository";
import type { KvRepository } from "../repositories/kv-repository";
import type { FetchRunRepository } from "../repositories/fetch-run-repository";
import type { NewEvent } from "../db/schema";
import { dateRange, clampStartDate, today, getDefaultStartDate, addDays } from "../lib/date";

export interface FetchResult {
  runId: number;
  eventsCount: number;
  dateFrom: string;
  dateTo: string;
  hasErrors: boolean;
  lastSuccessDate: string | null;
  errorSummary?: string;
  wasClamped?: boolean;
}

export class FetchService {
  constructor(
    private egovClient: EgovClient,
    private eventRepo: EventRepository,
    private kvRepo: KvRepository,
    private fetchRunRepo: FetchRunRepository,
  ) {}

  /**
   * 手動実行用: from/to 指定で取得
   */
  async execute(from: string, to: string): Promise<FetchResult> {
    const run = await this.fetchRunRepo.create({ dateFrom: from, dateTo: to });
    let eventsCount = 0;
    let lastSuccessDate: string | null = null;

    for (const date of dateRange(from, to)) {
      try {
        const data = await this.egovClient.getUpdatedLaws(date);
        const events = data.map((item) => this.toNewEvent(item, date, run.id));
        const inserted = await this.eventRepo.upsertMany(events);
        eventsCount += inserted;
        lastSuccessDate = date;
      } catch (e) {
        const errorMsg = e instanceof Error ? e.message : String(e);
        await this.fetchRunRepo.markPartial(run.id, eventsCount, errorMsg);
        return {
          runId: run.id,
          eventsCount,
          dateFrom: from,
          dateTo: to,
          hasErrors: true,
          lastSuccessDate,
          errorSummary: errorMsg,
        };
      }
    }

    await this.fetchRunRepo.markSuccess(run.id, eventsCount);
    return {
      runId: run.id,
      eventsCount,
      dateFrom: from,
      dateTo: to,
      hasErrors: false,
      lastSuccessDate: to,
    };
  }

  /**
   * 自動実行用: last_success_date から today まで
   */
  async executeAuto(): Promise<FetchResult> {
    const lastDate = await this.kvRepo.get("last_success_date");
    let startDate = lastDate ? addDays(lastDate, 1) : getDefaultStartDate();

    const endDate = today();

    if (startDate > endDate) {
      return {
        runId: 0,
        eventsCount: 0,
        dateFrom: startDate,
        dateTo: endDate,
        hasErrors: false,
        lastSuccessDate: endDate,
      };
    }

    // 3ヶ月制限ガード
    const clamped = clampStartDate(startDate);
    startDate = clamped.date;

    const result = await this.execute(startDate, endDate);

    // last_success_date を更新
    if (result.lastSuccessDate) {
      await this.kvRepo.set("last_success_date", result.lastSuccessDate);
    }

    return { ...result, wasClamped: clamped.wasClamped };
  }

  private toNewEvent(
    item: EgovLawUpdate,
    date: string,
    runId: number,
  ): NewEvent {
    return {
      dedupe_key: `${date}:${item.lawId}:${item.updateType ?? "unknown"}`,
      law_id: item.lawId,
      law_title: item.lawTitle,
      event_date: date,
      event_type: item.updateType ?? null,
      raw_json: JSON.stringify(item.rawData),
      fetch_run_id: runId,
    };
  }
}

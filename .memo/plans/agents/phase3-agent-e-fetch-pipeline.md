# Phase 3 - Agent E: データ取得パイプライン

## 担当: Agent E（Agent F と並列実行）

## 目標
e-Gov API v2 から法令更新データを取得し、DB に保存する一連のパイプラインが動作する状態。

## 前提
- Phase 0, 1, 2 が完了済み
- 以下のモジュールが利用可能:
  - `src/types/env.ts` (Agent A)
  - `src/types/egov.ts` (Agent A)
  - `src/repositories/event-repository.ts` (Agent B)
  - `src/repositories/kv-repository.ts` (Agent B)
  - `src/repositories/fetch-run-repository.ts` (Agent B)
  - `src/db/client.ts` (Agent B)
  - `src/db/schema.ts` (Agent B)
  - `src/lib/date.ts` (Agent D)
  - `src/lib/result.ts` (Agent D)
  - `src/lib/logger.ts` (Agent D)
  - `src/middleware/error-handler.ts` (Agent C — AppError)

## タスク一覧

### 3.1 e-Gov API v2 クライアント

**ファイル:** `src/services/egov-client.ts`
**テスト:** `test/services/egov-client.test.ts`

**仕様:**
- `EgovClient` インターフェース（`src/types/egov.ts`）を実装
- Workers の `fetch` API を使用（外部HTTPリクエスト）
- リトライ: exponential backoff, 最大3回
- タイムアウト: 10秒（`AbortController`）
- HTTPエラー（5xx）→ リトライ対象
- HTTPエラー（4xx）→ リトライせず即エラー

```typescript
import type { EgovClient, EgovLawUpdate } from "../types/egov";

export class EgovApiClient implements EgovClient {
  // TODO: confirm actual base URL
  private readonly baseUrl = "https://laws.e-gov.go.jp/api/v2";

  async getUpdatedLaws(date: string): Promise<EgovLawUpdate[]> {
    // TODO: confirm actual endpoint and parameters
    const url = `${this.baseUrl}/updated?date=${date}`;
    const response = await this.fetchWithRetry(url);
    const data = await response.json();
    return this.parseResponse(data);
  }

  private async fetchWithRetry(
    url: string,
    maxRetries = 3
  ): Promise<Response> {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10_000);

        const response = await fetch(url, { signal: controller.signal });
        clearTimeout(timeout);

        if (response.ok) return response;

        if (response.status >= 500 && attempt < maxRetries) {
          await this.backoff(attempt);
          continue;
        }

        throw new Error(`e-Gov API error: ${response.status} ${response.statusText}`);
      } catch (e) {
        if (attempt >= maxRetries) throw e;
        if (e instanceof DOMException && e.name === "AbortError") {
          await this.backoff(attempt);
          continue;
        }
        throw e;
      }
    }
    throw new Error("Unreachable");
  }

  private async backoff(attempt: number): Promise<void> {
    const delay = Math.min(1000 * 2 ** attempt, 10_000);
    await new Promise((r) => setTimeout(r, delay));
  }

  private parseResponse(data: unknown): EgovLawUpdate[] {
    // TODO: confirm actual response structure and implement parsing
    // 仮実装: data.items をマッピング
    return [];
  }
}
```

**テストケース（モック fetch 使用）:**
- 正常レスポンス → パース成功
- 500エラー → リトライ後に成功
- 500エラー → 3回リトライ後に失敗
- 400エラー → リトライせず即エラー
- タイムアウト → リトライ後に成功
- レスポンスパースエラー → 適切なエラーメッセージ

**Done定義:** モック HTTP でリトライ・パースのテストが通る

---

### 3.2 FetchService

**ファイル:** `src/services/fetch-service.ts`
**テスト:** `test/services/fetch-service.test.ts`

**仕様:**
- 日付範囲ループで e-Gov API からデータ取得 → DB に upsert
- `fetch_runs` に実行ログを記録
- 部分成功対応（途中で失敗しても成功分は保存）
- 3ヶ月制限ガード（`clampStartDate` 使用）

```typescript
import type { EgovClient } from "../types/egov";
import type { EventRepository } from "../repositories/event-repository";
import type { KvRepository } from "../repositories/kv-repository";
import type { FetchRunRepository } from "../repositories/fetch-run-repository";
import { dateRange, clampStartDate, today, getDefaultStartDate } from "../lib/date";
import type { Result } from "../lib/result";
import { ok, err } from "../lib/result";

export interface FetchResult {
  runId: number;
  eventsCount: number;
  dateFrom: string;
  dateTo: string;
  hasErrors: boolean;
  lastSuccessDate: string | null;
  errorSummary?: string;
}

export class FetchService {
  constructor(
    private egovClient: EgovClient,
    private eventRepo: EventRepository,
    private kvRepo: KvRepository,
    private fetchRunRepo: FetchRunRepository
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
    let startDate = lastDate
      ? addDays(lastDate, 1)
      : getDefaultStartDate();

    const endDate = today();

    if (startDate > endDate) {
      // 取得不要（既に最新）
      // RunLog は作らない
      return { runId: 0, eventsCount: 0, dateFrom: startDate, dateTo: endDate, hasErrors: false, lastSuccessDate: endDate };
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

  private toNewEvent(item: EgovLawUpdate, date: string, runId: number): NewEvent {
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
```

**テストケース（モック Repository + モック EgovClient）:**
- 正常: 3日分取得 → 全成功、eventsCount 正しい
- 部分成功: 2日目で失敗 → 1日目は保存、lastSuccessDate = 1日目
- 空データ: e-Gov API が空配列を返す → 正常終了
- 重複: upsertMany が重複をスキップ → eventsCount は新規分のみ
- executeAuto: last_success_date がない → デフォルト7日前から
- executeAuto: 3ヶ月制限 → 89日前に自動調整
- executeAuto: last_success_date が today → 取得不要

**Done定義:** 全テストケースが通る

---

### 3.6 DB スキーマ型（補完）

Agent B が `src/db/schema.ts` を作成しているが、FetchService で必要な追加の型があれば補完する。

**確認事項:**
- `NewEvent` 型が `src/db/schema.ts` に含まれているか
- `FetchResult` の拡張型（`wasClamped` フィールド等）

---

## 成果物

```
src/
└── services/
    ├── egov-client.ts
    └── fetch-service.ts
test/
└── services/
    ├── egov-client.test.ts
    └── fetch-service.test.ts
```

## 他エージェントとの依存関係

| 依存する成果物 | 提供元 |
|-------------|-------|
| `src/types/egov.ts` | Agent A (1.4) |
| `src/types/env.ts` | Agent A (1.2) |
| `src/repositories/*` | Agent B (1.6, 1.7) |
| `src/db/schema.ts` | Agent B |
| `src/lib/date.ts` | Agent D (2.3) |
| `src/lib/result.ts` | Agent D (2.4) |
| `src/lib/logger.ts` | Agent D (2.5) |
| `src/middleware/error-handler.ts` | Agent C (2.2 — AppError) |

| 提供する成果物 | 依存するエージェント |
|-------------|-----------------|
| `egov-client.ts` | （直接依存なし。FetchService 経由で使用） |
| `fetch-service.ts` | Agent H (4.5 POST /run/fetch), Phase 4 scheduled handler |

## 確認事項（実装中に解決）

- [ ] e-Gov API v2 の実際のエンドポイントURL
- [ ] リクエストパラメータ（日付形式）
- [ ] レスポンスのJSON構造
- [ ] dedupe_key の方式決定（APIに一意IDがあるかどうか）

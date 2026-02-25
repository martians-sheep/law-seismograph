# Phase 4 - Agent H: POST系ハンドラ

## 担当: Agent H（Agent G と並列実行）

## 目標
POST /events/:id/mark-notified, POST /run/fetch, POST /run/notify が動作する状態。

## 前提
- Phase 0-3 完了済み
- **Agent G がルーター定義（4.1）を完了していること**
- 以下のモジュールが利用可能:
  - `src/router.ts` (Agent G — 4.1)
  - `src/types/api.ts` (Agent A)
  - `src/types/env.ts` (Agent A)
  - `src/repositories/event-repository.ts` (Agent B)
  - `src/repositories/kv-repository.ts` (Agent B)
  - `src/repositories/fetch-run-repository.ts` (Agent B)
  - `src/db/client.ts` (Agent B)
  - `src/middleware/error-handler.ts` (Agent C — AppError, notFound, validationError)
  - `src/lib/date.ts` (Agent D)
  - `src/services/fetch-service.ts` (Agent E)
  - `src/services/notify-service.ts` (Agent F)
  - `src/notifications/slack-notifier.ts` (Agent F)

## ブロッカー
- Agent G の `src/router.ts` が完成していること（ルートを追加するため）
- Agent E の `fetch-service.ts` と Agent F の `notify-service.ts` が完成していること

## タスク一覧

### 4.4 POST /events/:id/mark-notified

**ファイル:** `src/handlers/events.ts`（Agent G の GET ハンドラがあるファイルに追加）
**テスト:** `test/handlers/events.test.ts`（Agent G のテストファイルに追加）

**仕様:**
- パスパラメータ `:id` を整数として取得
- `eventRepo.findById(id)` → 不在なら 404
- `eventRepo.markNotified(id)` → `notified_at` を更新
- 成功 → `200 { ok: true, id, notified_at }`

```typescript
eventsRoutes.post("/events/:id/mark-notified", async (c) => {
  const idStr = c.req.param("id");
  const id = parseInt(idStr, 10);

  if (isNaN(id) || id <= 0) {
    throw validationError("Parameter 'id' must be a positive integer");
  }

  const db = createDb(c.env);
  const eventRepo = new EventRepository(db);

  const event = await eventRepo.findById(id);
  if (!event) {
    throw notFound(`Event not found: ${id}`);
  }

  const success = await eventRepo.markNotified(id);
  if (!success) {
    // 既に通知済み（競合）の場合も成功として扱う
  }

  return c.json({
    ok: true as const,
    id,
    notified_at: new Date().toISOString(),
  });
});
```

**テストケース:**

| # | ケース | 期待結果 |
|---|--------|---------|
| 1 | 正常: 未通知イベント | 200 `{ ok: true, id, notified_at }` |
| 2 | 正常: 既に通知済み | 200（冪等） |
| 3 | 存在しないID | 404 NOT_FOUND |
| 4 | ID が数値でない | 400 VALIDATION_ERROR |
| 5 | ID が負数 | 400 VALIDATION_ERROR |
| 6 | 認証なし | 401 UNAUTHORIZED |

**Done定義:** 全テストケースが通る

---

### 4.5 POST /run/fetch

**ファイル:** `src/handlers/run.ts`
**テスト:** `test/handlers/run.test.ts`

**仕様:**
- オプショナルボディ: `{ from?: "YYYYMMDD", to?: "YYYYMMDD" }`
- ボディなし or 空 → `fetchService.executeAuto()` を呼ぶ
- from/to 指定 → バリデーション後 `fetchService.execute(from, to)` を呼ぶ
- e-Gov API エラー → 502 EGOV_API_ERROR（ただし部分成功の場合は 200 で hasErrors=true）

```typescript
import { Hono } from "hono";
import type { Env } from "../types/env";
import { FetchService } from "../services/fetch-service";
import { EgovApiClient } from "../services/egov-client";
import { EventRepository } from "../repositories/event-repository";
import { KvRepository } from "../repositories/kv-repository";
import { FetchRunRepository } from "../repositories/fetch-run-repository";
import { createDb } from "../db/client";
import { isValidYYYYMMDD } from "../lib/date";
import { validationError, egovApiError } from "../middleware/error-handler";

type HonoEnv = { Bindings: Env };

export const runRoutes = new Hono<HonoEnv>();

runRoutes.post("/run/fetch", async (c) => {
  const body = await c.req.json().catch(() => ({}));

  const from = body?.from as string | undefined;
  const to = body?.to as string | undefined;

  // バリデーション
  if (from && !isValidYYYYMMDD(from)) {
    throw validationError("Parameter 'from' must be YYYYMMDD format");
  }
  if (to && !isValidYYYYMMDD(to)) {
    throw validationError("Parameter 'to' must be YYYYMMDD format");
  }
  if ((from && !to) || (!from && to)) {
    throw validationError("Both 'from' and 'to' must be provided together");
  }

  // サービス組み立て
  const db = createDb(c.env);
  const egovClient = new EgovApiClient();
  const eventRepo = new EventRepository(db);
  const kvRepo = new KvRepository(db);
  const fetchRunRepo = new FetchRunRepository(db);
  const fetchService = new FetchService(egovClient, eventRepo, kvRepo, fetchRunRepo);

  // 実行
  const result = from && to
    ? await fetchService.execute(from, to)
    : await fetchService.executeAuto();

  return c.json({
    ok: true as const,
    run_id: result.runId,
    events_count: result.eventsCount,
    date_from: result.dateFrom,
    date_to: result.dateTo,
    ...(result.hasErrors && { has_errors: true, error_summary: result.errorSummary }),
  });
});
```

**テストケース:**

| # | ケース | 期待結果 |
|---|--------|---------|
| 1 | ボディなし → executeAuto | 200 + 結果JSON |
| 2 | from/to 指定 → execute | 200 + 結果JSON |
| 3 | from のみ指定（to なし） | 400 VALIDATION_ERROR |
| 4 | from が不正形式 | 400 VALIDATION_ERROR |
| 5 | 部分成功 | 200 + has_errors=true |
| 6 | 認証なし | 401 UNAUTHORIZED |

**Done定義:** 全テストケースが通る

---

### 4.6 POST /run/notify

**ファイル:** `src/handlers/run.ts`（同ファイルに追加）
**テスト:** `test/handlers/run.test.ts`（同ファイルに追加）

**仕様:**
- ボディ不要
- `notifyService.execute()` を呼んで結果を返す
- 通知失敗時は 502 or 500

```typescript
runRoutes.post("/run/notify", async (c) => {
  const db = createDb(c.env);
  const eventRepo = new EventRepository(db);
  const notifier = new SlackNotifier(c.env.SLACK_WEBHOOK_URL);
  const notifyService = new NotifyService(eventRepo, notifier);

  const result = await notifyService.execute();

  return c.json({
    ok: true as const,
    notified_count: result.notifiedCount,
  });
});
```

**テストケース:**

| # | ケース | 期待結果 |
|---|--------|---------|
| 1 | 未通知イベントあり | 200 `{ ok, notified_count: N }` |
| 2 | 未通知イベントなし | 200 `{ ok, notified_count: 0 }` |
| 3 | 認証なし | 401 UNAUTHORIZED |

**Done定義:** 全テストケースが通る

---

## ルーターへのルート登録

Agent G が作成した `src/router.ts` に POST ルートを追加:

```typescript
// src/router.ts に追加
import { runRoutes } from "./handlers/run";

// 既存の GET ルート（Agent G）に加えて:
app.route("/", runRoutes);
```

**注意:** `src/handlers/events.ts` の POST ルート（mark-notified）は Agent G が作成した
events ルートグループに追加する形になる。

---

## 成果物

```
src/
├── handlers/
│   ├── events.ts    # POST /events/:id/mark-notified を追加（Agent G の GET と同居）
│   └── run.ts       # POST /run/fetch, POST /run/notify
test/
└── handlers/
    ├── events.test.ts  # mark-notified のテストを追加
    └── run.test.ts
```

## 他エージェントとの依存関係

| 依存する成果物 | 提供元 |
|-------------|-------|
| `src/router.ts` | **Agent G (4.1)** — ブロッカー |
| `src/handlers/events.ts` | Agent G (4.3) — 同ファイルに POST を追加 |
| `src/services/fetch-service.ts` | **Agent E (3.2)** — ブロッカー |
| `src/services/notify-service.ts` | **Agent F (3.5)** — ブロッカー |
| `src/notifications/slack-notifier.ts` | Agent F (3.3) |
| `src/repositories/*` | Agent B (1.6, 1.7) |
| `src/middleware/error-handler.ts` | Agent C (2.2) |
| `src/lib/date.ts` | Agent D (2.3) |
| `src/db/client.ts` | Agent B (1.5) |

| 提供する成果物 | 依存するエージェント |
|-------------|-----------------|
| `src/handlers/run.ts` | Phase 5（結合テスト） |

## DI（依存性注入）パターン

各ハンドラ内でサービスとリポジトリを組み立てている。
これは Workers のステートレス特性に合わせた設計:

```
Request → Handler → createDb(env) → Repository → Service → Response
```

将来リファクタする場合は Hono の `c.set()` / `c.get()` でミドルウェアから注入する方式に変更可能。
MVP ではハンドラ内での直接生成で十分。

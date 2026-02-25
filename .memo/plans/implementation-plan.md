# law-seismograph 統合実装計画

## 概要

Cloudflare Workers上に、e-Gov法令API v2から「更新法令イベント」を定期取得・保存・通知するシステムを構築する。
Web API（fetch handler）とBatch（scheduled handler）を**同一Workerプロジェクト**で提供する。

---

## 1. アーキテクチャ全体像

```
┌─────────────────────────────────────────────────────────┐
│                  Cloudflare Worker                       │
│                                                         │
│  ┌──────────────┐         ┌──────────────────┐          │
│  │ fetch handler │         │ scheduled handler │          │
│  │  (Web API)    │         │  (Cron Triggers)  │          │
│  └──────┬───────┘         └────────┬─────────┘          │
│         │                          │                     │
│         ▼                          ▼                     │
│  ┌────────────────────────────────────────┐              │
│  │          Core Services (共通)           │              │
│  │  ┌────────────┐  ┌──────────────┐      │              │
│  │  │ FetchService│  │NotifyService │      │              │
│  │  └─────┬──────┘  └──────┬───────┘      │              │
│  │        │                │               │              │
│  │        ▼                ▼               │              │
│  │  ┌──────────────────────────┐           │              │
│  │  │     Repository Layer     │           │              │
│  │  └────────────┬─────────────┘           │              │
│  └───────────────┼─────────────────────────┘              │
│                  │                                        │
│                  ▼                                        │
│           ┌───────────┐                                  │
│           │   Turso    │                                  │
│           │  (libSQL)  │                                  │
│           └───────────┘                                  │
└─────────────────────────────────────────────────────────┘
         ▲                          │
         │                          ▼
    HTTP Clients              ┌───────────┐
                              │  e-Gov    │
                              │  API v2   │
                              └───────────┘
                                    │
                                    ▼
                              ┌───────────┐
                              │   Slack    │
                              │  Webhook   │
                              └───────────┘
```

**設計原則**: FetchService / NotifyService を共通化し、Web API からの手動実行と Cron からの自動実行で同じロジックを呼ぶ。

---

## 2. ディレクトリ構成

```
law-seismograph/
├── src/
│   ├── index.ts                  # Worker エントリ（fetch + scheduled）
│   ├── router.ts                 # ルーティング定義
│   ├── handlers/
│   │   ├── health.ts             # GET /health
│   │   ├── events.ts             # GET /events, POST /events/:id/mark-notified
│   │   └── run.ts                # POST /run/fetch, POST /run/notify
│   ├── services/
│   │   ├── fetch-service.ts      # e-Gov取得 → DB保存（共通）
│   │   ├── notify-service.ts     # 未通知イベント → 通知 → DB更新（共通）
│   │   └── egov-client.ts        # e-Gov API v2 HTTPクライアント
│   ├── repositories/
│   │   ├── event-repository.ts   # law_update_events CRUD
│   │   ├── kv-repository.ts      # kv テーブル操作
│   │   └── fetch-run-repository.ts # fetch_runs CRUD
│   ├── notifications/
│   │   ├── notifier.ts           # Notifier インターフェース
│   │   └── slack-notifier.ts     # Slack webhook 実装
│   ├── db/
│   │   ├── client.ts             # Turso クライアント生成
│   │   ├── schema.ts             # テーブル定義（型）
│   │   └── migrations/
│   │       └── 001_init.sql      # 初期マイグレーション
│   ├── middleware/
│   │   ├── auth.ts               # APIキー認証
│   │   └── error-handler.ts      # エラーハンドリング共通化
│   ├── types/
│   │   ├── env.ts                # Env 型定義
│   │   ├── egov.ts               # e-Gov API レスポンス型（仮）
│   │   └── api.ts                # API リクエスト/レスポンス型
│   └── lib/
│       ├── date.ts               # 日付ユーティリティ
│       ├── result.ts             # Result型（エラーハンドリング）
│       └── logger.ts             # 構造化ログ
├── test/
│   ├── services/
│   │   ├── fetch-service.test.ts
│   │   └── notify-service.test.ts
│   ├── handlers/
│   │   ├── events.test.ts
│   │   └── run.test.ts
│   ├── repositories/
│   │   └── event-repository.test.ts
│   └── helpers/
│       └── test-db.ts            # テスト用DBセットアップ
├── wrangler.toml
├── package.json
├── tsconfig.json
├── vitest.config.ts
└── .dev.vars                     # ローカル開発用シークレット
```

---

## 3. データモデル

### 3.1 スキーマ（001_init.sql）

```sql
-- キーバリューストア（last_success_date等）
CREATE TABLE IF NOT EXISTS kv (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- バッチ実行ログ
CREATE TABLE IF NOT EXISTS fetch_runs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at  TEXT NOT NULL,
  finished_at TEXT,
  status      TEXT NOT NULL DEFAULT 'running',  -- running | success | partial | failed
  date_from   TEXT NOT NULL,                     -- 取得対象開始日 YYYYMMDD
  date_to     TEXT NOT NULL,                     -- 取得対象終了日 YYYYMMDD
  events_count INTEGER DEFAULT 0,
  error_message TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 法令更新イベント
CREATE TABLE IF NOT EXISTS law_update_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key  TEXT NOT NULL UNIQUE,              -- 重複排除キー
  law_id      TEXT NOT NULL,                      -- 法令ID（e-Gov側）
  law_title   TEXT NOT NULL,                      -- 法令名
  event_date  TEXT NOT NULL,                      -- 更新日 YYYYMMDD
  event_type  TEXT,                               -- 更新種別（新規制定/改正/廃止等）
  notified_at TEXT,                               -- 通知済み日時（NULLなら未通知）
  raw_json    TEXT,                               -- e-Govからの生レスポンス（無料枠配慮で省略可）
  fetch_run_id INTEGER REFERENCES fetch_runs(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- インデックス
CREATE INDEX IF NOT EXISTS idx_events_notified ON law_update_events(notified_at);
CREATE INDEX IF NOT EXISTS idx_events_event_date ON law_update_events(event_date);
CREATE INDEX IF NOT EXISTS idx_events_created_at ON law_update_events(created_at);
CREATE INDEX IF NOT EXISTS idx_fetch_runs_status ON fetch_runs(status);
```

### 3.2 dedupe_key の設計

**優先順位（API仕様確認後に決定）**:

1. **APIに一意ID（revision/updateId等）がある場合**:
   ```
   dedupe_key = `${event_date}:${law_id}:${source_row_id}`
   ```
2. **一意IDがない場合（フォールバック）**:
   ```
   dedupe_key = `${event_date}:${law_id}:${sha256(trimmed_raw_json).slice(0, 16)}`
   ```
   raw_json の内容ハッシュで同日・同法令の複数イベントを区別する。

- UNIQUE制約により INSERT OR IGNORE で自然に重複排除
- `event_type` だけでは同日・同法令で複数イベントが起きた場合に衝突するため採用しない
- **確認事項**: e-Gov API v2 のレスポンスに一意識別子が含まれるか確認し、方式1/2を確定する

### 3.3 マイグレーション方針

- MVPでは `001_init.sql` を**手動で1回だけ適用**する（自動実行しない）
  - 方法A: Turso CLI で直接実行（`turso db shell <db> < 001_init.sql`）
  - 方法B: `POST /admin/migrate`（APIキー必須）を用意し、デプロイ後に1回叩く
- リクエスト到着時の暗黙DDLは行わない（失敗時の挙動が読みにくく、同時実行で競合するリスクがある）
- 将来: `drizzle-orm` 等のマイグレーションツール導入を検討

---

## 4. ルーティング設計

### 4.1 エンドポイント一覧

| メソッド | パス | 認証 | 説明 |
|---------|------|------|------|
| GET | `/health` | 不要 | ヘルスチェック |
| GET | `/events` | 必要 | イベント一覧取得（フィルタ・ページネーション） |
| POST | `/events/:id/mark-notified` | 必要 | イベントを手動で通知済みにする |
| POST | `/run/fetch` | 必要 | 手動で増分取得を実行 |
| POST | `/run/notify` | 必要 | 手動で通知を実行 |
| POST | `/admin/migrate` | 必要 | マイグレーション手動実行（デプロイ後に1回） |

### 4.2 リクエスト/レスポンス例

#### GET /health
```json
// Response 200
{
  "status": "ok",
  "timestamp": "2026-02-24T12:00:00Z"
}
```

#### GET /events
```
GET /events?from=20260101&to=20260224&notified=0&limit=20&cursor=abc123
```
```json
// Response 200
{
  "events": [
    {
      "id": 1,
      "dedupe_key": "20260220:法令ID:改正",
      "law_id": "...",
      "law_title": "○○法",
      "event_date": "20260220",
      "event_type": "改正",
      "notified_at": null,
      "created_at": "2026-02-20T10:00:00Z"
    }
  ],
  "next_cursor": "def456",
  "has_more": true
}
```

#### POST /events/:id/mark-notified
```json
// Response 200
{ "ok": true, "id": 1, "notified_at": "2026-02-24T12:00:00Z" }
```

#### POST /run/fetch
```json
// Request body (optional)
{ "from": "20260220", "to": "20260224" }

// Response 200
{
  "ok": true,
  "run_id": 5,
  "events_count": 3,
  "date_from": "20260220",
  "date_to": "20260224"
}
```

#### POST /run/notify
```json
// Response 200
{
  "ok": true,
  "notified_count": 3
}
```

### 4.3 エラー設計

```json
// 共通エラーレスポンス
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Parameter 'from' must be YYYYMMDD format"
  }
}
```

| コード | HTTP Status | 用途 |
|--------|------------|------|
| `UNAUTHORIZED` | 401 | APIキー不正・未提供 |
| `NOT_FOUND` | 404 | リソース不在 |
| `VALIDATION_ERROR` | 400 | パラメータ不正 |
| `EGOV_API_ERROR` | 502 | e-Gov API 障害 |
| `INTERNAL_ERROR` | 500 | 予期しないエラー |

### 4.4 カーソルページネーション

- **並び順固定**: `ORDER BY event_date DESC, id DESC`
- **cursor**: `base64("${event_date}:${id}")`（複合カーソル）
  - WHERE句: `(event_date < ? OR (event_date = ? AND id < ?))`
  - フィルタ条件（from/to/notified）と組み合わせても抜け・重複が出ない
- `limit` デフォルト 20、最大 100
- `has_more` フラグでクライアント側が次ページの有無を判断

---

## 5. Batch処理フロー

### 5.1 Cron設計

```toml
# wrangler.toml
[triggers]
crons = ["0 21 * * *"]  # 毎日 21:00 UTC（JST 06:00）
```

- 初期は1日1回。負荷状況に応じて増やせるよう設計
- 将来Worker分割が必要な場合は、fetch/notify を別Workerに分離可能（Service Bindingsで接続）

### 5.2 処理ステップ（疑似コード）

```typescript
async function scheduledHandler(env: Env): Promise<void> {
  // 1. last_success_date 取得
  const lastDate = await kvRepo.get("last_success_date");
  const startDate = lastDate ? addDays(lastDate, 1) : getDefaultStartDate();
  const endDate = today();

  if (startDate > endDate) return; // 取得不要

  // 2. FetchService: 日付ループで e-Gov API から取得 → DB保存
  const fetchResult = await fetchService.execute(startDate, endDate);

  if (fetchResult.hasErrors) {
    // 3a. 部分成功: 成功した最終日付まで last_success_date を更新
    await kvRepo.set("last_success_date", fetchResult.lastSuccessDate);
    await notifyService.sendAlert(`Fetch partially failed: ${fetchResult.errorSummary}`);
  } else {
    // 3b. 全成功: today に更新
    await kvRepo.set("last_success_date", endDate);
  }

  // 4. NotifyService: 未通知イベントを通知
  await notifyService.execute();
}
```

### 5.3 FetchService 詳細

```typescript
class FetchService {
  async execute(from: string, to: string): Promise<FetchResult> {
    const run = await fetchRunRepo.create({ dateFrom: from, dateTo: to });

    for (const date of dateRange(from, to)) {
      try {
        const data = await egovClient.getUpdatedLaws(date);
        const events = data.map(item => toEvent(item, date, run.id));
        await eventRepo.upsertMany(events); // INSERT OR IGNORE
      } catch (e) {
        if (isRetryable(e)) {
          // 最大3回リトライ（exponential backoff）
          await retry(() => egovClient.getUpdatedLaws(date), 3);
        } else {
          await fetchRunRepo.markFailed(run.id, e.message);
          return { hasErrors: true, lastSuccessDate: prevDate, errorSummary: e.message };
        }
      }
    }

    await fetchRunRepo.markSuccess(run.id, eventsCount);
    return { hasErrors: false, lastSuccessDate: to };
  }
}
```

### 5.4 取得範囲の計算

- `last_success_date` が NULL（初回）→ `today - 7日` をデフォルト開始日とする
- **3ヶ月制限の運用対策**: 90日以上未実行の場合は `today - 89日` に自動調整 + アラート通知
- `last_success_date` の更新は成功した最終日付まで（部分成功に対応）

---

## 6. 通知設計

### 6.1 Notifier インターフェース

```typescript
interface Notifier {
  send(message: NotificationMessage): Promise<void>;
  sendAlert(message: string): Promise<void>;
}
```

- MVP: `SlackNotifier`（Webhook URL で送信）
- 将来: `EmailNotifier`, `DiscordNotifier` 等を追加可能

### 6.2 通知メッセージフォーマット（Slack）

```
📋 法令更新通知（3件）
────────────────────
• [改正] ○○法（2026/02/20）
• [新規制定] △△法（2026/02/20）
• [廃止] □□法（2026/02/21）
────────────────────
詳細: https://<worker-url>/events?from=20260220&to=20260221
```

### 6.3 NotifyService フロー

1. `notified_at IS NULL` のイベントを取得（最大100件/回）
2. イベントをまとめて1メッセージで通知
3. 通知成功 → 条件付きUPDATEで `notified_at` を更新:
   ```sql
   UPDATE law_update_events SET notified_at = ? WHERE id = ? AND notified_at IS NULL
   ```
   複数件を `client.batch()` で1回のリクエストにまとめて投げる
4. 通知失敗 → `notified_at` を更新しない（次回再送される）= 自然なリトライ
5. **二重通知防止**: `AND notified_at IS NULL` の条件付きUPDATEにより、並行実行されても片方しか更新できない

---

## 7. e-Gov API v2 クライアント

### 7.1 仮インターフェース

```typescript
// ⚠️ 確認事項: 実際のエンドポイント・パラメータ名はe-Gov API v2仕様書で確認が必要
interface EgovClient {
  /** 指定日の更新法令データを取得 */
  getUpdatedLaws(date: string): Promise<EgovLawUpdate[]>;
}

interface EgovLawUpdate {
  lawId: string;          // 法令ID（仮）
  lawTitle: string;       // 法令名（仮）
  updateType: string;     // 更新種別（仮）
  // ... 他のフィールドは raw_json として保存
}
```

### 7.2 確認事項（e-Gov API v2）

- [ ] 更新法令データ取得のエンドポイントURL
- [ ] リクエストパラメータ（日付形式、ページネーション有無）
- [ ] レスポンスのJSON構造・フィールド名
- [ ] レート制限・同時接続制限
- [ ] 過去データの取得可能期間（3ヶ月制限の正確な仕様）
- [ ] 認証方式（APIキー等が必要か）

---

## 8. Turso接続設計

### 8.1 Workers互換クライアント

```typescript
import { createClient } from "@libsql/client/web";

export function createDb(env: Env) {
  return createClient({
    url: env.TURSO_URL,
    authToken: env.TURSO_AUTH_TOKEN,
  });
}
```

### 8.2 注意点

- `@libsql/client/web` を使用（`@libsql/client` はNode.js向けで Workers非互換）
- 接続はリクエストごとに生成（Workers はステートレス）
- トランザクション: `client.batch()` で複数文をアトミックに実行
- **無料枠配慮**: raw_json のサイズ上限を設ける（例: 10KB/レコード、超過時はトリム）

### 8.3 古いレコードの削除

- 6ヶ月以上前のイベントを月次で削除する仕組み（将来タスク、MVPでは手動）
- `raw_json` は通知完了後に圧縮/削除する選択肢も検討

---

## 9. セキュリティ設計

### 9.1 APIキー認証

```typescript
function authMiddleware(request: Request, env: Env): Response | null {
  const apiKey = request.headers.get("X-API-Key");
  if (!apiKey || apiKey !== env.API_KEY) {
    return jsonResponse({ error: { code: "UNAUTHORIZED", message: "Invalid API key" } }, 401);
  }
  return null; // 認証OK
}
```

- `API_KEY` は wrangler secret で管理
- `/health` のみ認証不要
- 将来: JWT / OAuth2 に拡張可能な構造

### 9.2 その他

- ログに `TURSO_AUTH_TOKEN`, `API_KEY`, `SLACK_WEBHOOK_URL` を出力しない
- e-Gov API レスポンスの個人情報有無を確認し、必要なら `raw_json` からマスキング
- レート制限: MVP では Cloudflare の標準制限に依存（将来はカスタム制限を追加）

---

## 10. テスト計画

### 10.1 テストスタック

- **テストフレームワーク**: Vitest
- **Workers テスト**: `@cloudflare/vitest-pool-workers`（Miniflare v3統合）
- **DB**: テスト用 libSQL インメモリ or ローカル Turso

### 10.2 ユニットテスト

| 対象 | テスト内容 |
|------|-----------|
| FetchService | 日付範囲計算、3ヶ月制限ガード、部分成功処理 |
| NotifyService | 未通知イベント取得、通知失敗時の再送、二重通知防止 |
| EgovClient | レスポンスパース、リトライ、タイムアウト |
| Repositories | CRUD操作、dedupe_key重複時のIGNORE動作 |
| 日付ユーティリティ | dateRange, addDays, YYYYMMDD変換 |

### 10.3 結合テスト

- Miniflare で Workers 環境を再現
- `scheduled` イベントのローカル発火テスト
- 全エンドポイントの E2E テスト

### 10.4 ローカル開発

```bash
# ローカルサーバー起動（Miniflare）
npx wrangler dev

# Cron の手動発火
curl "http://localhost:8787/__scheduled?cron=0+21+*+*+*"

# テスト実行
npx vitest
```

---

## 11. デプロイ計画

### 11.1 環境変数・シークレット

| 種別 | 変数名 | 設定方法 |
|------|--------|---------|
| Secret | `TURSO_URL` | `wrangler secret put` |
| Secret | `TURSO_AUTH_TOKEN` | `wrangler secret put` |
| Secret | `API_KEY` | `wrangler secret put` |
| Secret | `SLACK_WEBHOOK_URL` | `wrangler secret put` |
| Config | `ENVIRONMENT` | wrangler.toml `[vars]` |

### 11.2 wrangler.toml

```toml
name = "law-seismograph"
main = "src/index.ts"
compatibility_date = "2024-12-01"

[triggers]
crons = ["0 21 * * *"]  # JST 06:00

[vars]
ENVIRONMENT = "production"
```

### 11.3 CI（GitHub Actions）

```yaml
# .github/workflows/deploy.yml
on:
  push:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
      - run: npm ci
      - run: npm test

  deploy:
    needs: test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
      - run: npm ci
      - run: npx wrangler deploy
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
```

---

## 12. リスクと対策

| リスク | 影響 | 対策 |
|--------|------|------|
| e-Gov API 一時障害 | 取得失敗 | HTTP 5xx/timeout → 最大3回リトライ（exponential backoff）。部分成功対応。 |
| e-Gov API 3ヶ月制限 | 過去データ取得不可 | 90日超未実行時に自動調整 + アラート。運用手順書に定期確認を記載。 |
| 重複イベント | データ不整合 | `dedupe_key` UNIQUE制約 + INSERT OR IGNORE |
| 二重通知 | ユーザー混乱 | `notified_at` をトランザクション内で更新。通知失敗なら更新しない。 |
| Workers タイムアウト(30s) | バッチ途中終了 | 日付単位の部分成功。中断された日は次回再実行。 |
| Turso 無料枠超過 | サービス停止 | raw_json サイズ制限。古いレコードの定期削除。 |
| Slack webhook 障害 | 通知不達 | notified_at 未更新 → 次回自動再送。alert は別チャネル（将来）。 |
| Workers CPU 制限(10ms/50ms) | 処理落ち | 1日分ずつ処理。大量レコード時はページネーション取得。 |

---

## 13. タスク一覧（優先順位順）

### Phase 1: プロジェクト基盤（優先度: 最高）

| # | タスク | Done定義 |
|---|--------|---------|
| 1.1 | プロジェクト初期化（wrangler init, package.json, tsconfig, vitest） | `npx wrangler dev` でローカル起動でき、`npx vitest` が通る |
| 1.2 | Turso DB セットアップ + マイグレーションSQL作成 | Turso上にDB作成済み。`001_init.sql` でテーブル3つが作成される |
| 1.3 | DB クライアント + Repository層の実装 | `@libsql/client/web` でCRUD操作ができ、ユニットテストが通る |
| 1.4 | 型定義（Env, API, e-Gov仮型）+ lib（date, result, logger） | 型定義ファイルが揃い、日付ユーティリティのテストが通る |

### Phase 2: コアサービス（優先度: 高）

| # | タスク | Done定義 |
|---|--------|---------|
| 2.1 | e-Gov API v2 クライアント実装（仮IF + リトライ） | モック対象のHTTPクライアントが実装され、リトライロジックのテストが通る |
| 2.2 | FetchService 実装 | 日付ループ → e-Gov取得 → upsert → fetch_runs記録の一連が動作する |
| 2.3 | SlackNotifier 実装 | Slack webhook にメッセージ送信でき、テストが通る |
| 2.4 | NotifyService 実装 | 未通知イベント取得 → 通知 → notified_at更新の一連が動作する |

### Phase 3: Web API（優先度: 高）

| # | タスク | Done定義 |
|---|--------|---------|
| 3.1 | ルーター + ミドルウェア（認証, エラーハンドリング） | 認証付きルーティングが動作し、不正リクエストで適切なエラーが返る |
| 3.2 | GET /health 実装 | エンドポイントが200を返す |
| 3.3 | GET /events 実装（フィルタ + カーソルページネーション） | from/to/notified/limit/cursor パラメータが正しく動作する |
| 3.4 | POST /events/:id/mark-notified 実装 | 指定IDの notified_at が更新される |
| 3.5 | POST /run/fetch, /run/notify 実装 | FetchService/NotifyService を呼び出して結果を返す |

### Phase 4: Batch（優先度: 高）

| # | タスク | Done定義 |
|---|--------|---------|
| 4.1 | scheduled handler 実装 | Cron Triggers で FetchService → NotifyService が順に実行される |
| 4.2 | 3ヶ月制限ガード + 部分成功対応 | 90日超で自動調整。途中失敗時に last_success_date が部分更新される |
| 4.3 | 失敗アラート通知 | バッチ失敗時に Slack でアラートが送信される |

### Phase 5: テスト・デプロイ（優先度: 中）

| # | タスク | Done定義 |
|---|--------|---------|
| 5.1 | 結合テスト（Miniflare） | 全エンドポイント + scheduled handler の結合テストが通る |
| 5.2 | GitHub Actions CI/CD | push to main で テスト → デプロイ が自動実行される |
| 5.3 | 本番デプロイ + シークレット設定 | Cloudflare Workers に本番デプロイされ、/health が応答する |
| 5.4 | e-Gov API v2 実データ検証 | 実際のe-Gov APIからデータ取得 → DB保存 → 通知の一連が動作する |

### Phase 6（次フェーズ・MVP外）

- ウォッチリスト機能（特定法令のみ監視）
- Web UI（ダッシュボード）
- 施行日検知
- 法令diff表示
- 複数通知チャネル
- 古いレコード自動削除
- レート制限（カスタム）

---

## 14. 技術選定まとめ

| カテゴリ | 選定 | 理由 |
|---------|------|------|
| Runtime | Cloudflare Workers | 要件固定 |
| DB | Turso (libSQL) | 要件固定 |
| 言語 | TypeScript | 要件固定 |
| ルーティング | Hono | Workers対応、軽量、ミドルウェア機構が充実 |
| DB クライアント | @libsql/client/web | Workers互換、要件固定 |
| テスト | Vitest + @cloudflare/vitest-pool-workers | Workers公式推奨 |
| 通知 | Slack Incoming Webhook | シンプル、MVP向き |
| CI/CD | GitHub Actions + wrangler | 標準的な構成 |

---

## 15. 確認事項（実装開始前に解決が必要）

1. **e-Gov API v2 仕様**: エンドポイント、パラメータ、レスポンス形式、認証方式
2. **Turso プラン**: 無料枠の制限（行数、ストレージ、リクエスト数）の確認
3. **Slack workspace**: Webhook URL の発行
4. **Cloudflare アカウント**: Workers の無料枠確認（リクエスト数、CPU時間）
5. **ドメイン**: カスタムドメインを使うか Workers のサブドメインで運用するか

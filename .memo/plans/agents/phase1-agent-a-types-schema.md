# Phase 1 - Agent A: 型定義・スキーマ

## 担当: Agent A（Phase 1 の Agent B / Phase 2 の Agent C, D と並列実行）

## 目標
DB スキーマ SQL と全型定義ファイルが完成し、コンパイルが通る状態。

## 前提
- Phase 0 完了済み（package.json, tsconfig.json, wrangler.toml が存在）
- Hono, @libsql/client, @cloudflare/workers-types がインストール済み

## タスク一覧

### 1.1 マイグレーション SQL 作成

**ファイル:** `src/db/migrations/001_init.sql`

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
  date_from   TEXT NOT NULL,                     -- YYYYMMDD
  date_to     TEXT NOT NULL,                     -- YYYYMMDD
  events_count INTEGER DEFAULT 0,
  error_message TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 法令更新イベント
CREATE TABLE IF NOT EXISTS law_update_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key  TEXT NOT NULL UNIQUE,
  law_id      TEXT NOT NULL,
  law_title   TEXT NOT NULL,
  event_date  TEXT NOT NULL,                      -- YYYYMMDD
  event_type  TEXT,
  notified_at TEXT,
  raw_json    TEXT,
  fetch_run_id INTEGER REFERENCES fetch_runs(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- インデックス
CREATE INDEX IF NOT EXISTS idx_events_notified ON law_update_events(notified_at);
CREATE INDEX IF NOT EXISTS idx_events_event_date ON law_update_events(event_date);
CREATE INDEX IF NOT EXISTS idx_events_created_at ON law_update_events(created_at);
CREATE INDEX IF NOT EXISTS idx_fetch_runs_status ON fetch_runs(status);
```

**Done定義:** SQL ファイルが完成し、構文が正しい

---

### 1.2 型定義: Env

**ファイル:** `src/types/env.ts`

```typescript
export interface Env {
  // Secrets (wrangler secret put)
  TURSO_URL: string;
  TURSO_AUTH_TOKEN: string;
  API_KEY: string;
  SLACK_WEBHOOK_URL: string;

  // Vars (wrangler.toml [vars])
  ENVIRONMENT: string;
}
```

**Done定義:** 型定義ファイルが存在し、`npx tsc --noEmit` が通る

**重要:** Agent B（DB クライアント）がこの型に依存するため、早めに完成させること。

---

### 1.3 型定義: API リクエスト/レスポンス

**ファイル:** `src/types/api.ts`

以下の型を定義する:

```typescript
// --- リクエスト ---
/** GET /events のクエリパラメータ */
export interface EventsQuery {
  from?: string;      // YYYYMMDD
  to?: string;        // YYYYMMDD
  notified?: "0" | "1";
  limit?: number;     // 1-100, default 20
  cursor?: string;    // base64エンコード済み
}

/** POST /run/fetch のリクエストボディ */
export interface RunFetchBody {
  from?: string;      // YYYYMMDD
  to?: string;        // YYYYMMDD
}

// --- レスポンス ---
export interface HealthResponse {
  status: "ok";
  timestamp: string;  // ISO8601
}

export interface EventItem {
  id: number;
  dedupe_key: string;
  law_id: string;
  law_title: string;
  event_date: string;
  event_type: string | null;
  notified_at: string | null;
  created_at: string;
}

export interface EventsResponse {
  events: EventItem[];
  next_cursor: string | null;
  has_more: boolean;
}

export interface MarkNotifiedResponse {
  ok: true;
  id: number;
  notified_at: string;
}

export interface RunFetchResponse {
  ok: true;
  run_id: number;
  events_count: number;
  date_from: string;
  date_to: string;
}

export interface RunNotifyResponse {
  ok: true;
  notified_count: number;
}

// --- エラー ---
export type ErrorCode =
  | "UNAUTHORIZED"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "EGOV_API_ERROR"
  | "INTERNAL_ERROR";

export interface ErrorResponse {
  error: {
    code: ErrorCode;
    message: string;
  };
}
```

**Done定義:** 型定義ファイルが完成し、コンパイルが通る

---

### 1.4 型定義: e-Gov API（仮）

**ファイル:** `src/types/egov.ts`

```typescript
/**
 * ⚠️ 確認事項: e-Gov API v2 の実際の仕様に基づいて修正が必要
 * 以下は仮のインターフェース定義
 */

/** e-Gov API v2 から取得する更新法令データ */
export interface EgovLawUpdate {
  lawId: string;        // TODO: confirm actual field name
  lawTitle: string;     // TODO: confirm actual field name
  updateType: string;   // TODO: confirm actual field name (新規制定/改正/廃止等)
  rawData: unknown;     // 元のレスポンスオブジェクト全体
}

/** e-Gov API v2 のレスポンス全体 */
export interface EgovApiResponse {
  // TODO: confirm actual response structure
  items: unknown[];
  totalCount?: number;
}

/** e-Gov API クライアントのインターフェース */
export interface EgovClient {
  /** 指定日の更新法令データを取得 */
  getUpdatedLaws(date: string): Promise<EgovLawUpdate[]>;
}
```

**Done定義:** 型定義ファイルが完成し、`// TODO: confirm` コメントで未確定箇所が明示されている

---

## 成果物

```
src/
├── db/
│   └── migrations/
│       └── 001_init.sql
└── types/
    ├── env.ts
    ├── api.ts
    └── egov.ts
```

## 他エージェントとの依存関係

| 提供する成果物 | 依存するエージェント |
|-------------|-----------------|
| `src/types/env.ts` (1.2) | **Agent B** (1.5 DB クライアント) |
| `src/types/api.ts` (1.3) | Agent G (4.3 GET /events), Agent H (4.4-4.6) |
| `src/types/egov.ts` (1.4) | Agent E (3.1 e-Gov Client) |
| `001_init.sql` (1.1) | Agent B (1.6, 1.7 Repository) |

**特に 1.2 (Env型) は Agent B のブロッカーなので最優先で完成させること。**

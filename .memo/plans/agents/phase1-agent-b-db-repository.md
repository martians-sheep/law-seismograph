# Phase 1 - Agent B: DB接続・Repository層

## 担当: Agent B（Agent A / Phase 2 の Agent C, D と並列実行）

## 目標
Turso に接続し、3テーブルのCRUD操作がユニットテストで通る状態。

## 前提
- Phase 0 完了済み
- **Agent A の 1.2（src/types/env.ts）が完了済みであること**（ブロッカー）
- Agent A の 1.1（001_init.sql）の内容を参照してスキーマを理解する

## ブロッカー
Agent A の `src/types/env.ts` が完成するまでタスク 1.5 に着手できない。
1.2 完了を確認してから作業開始すること。

## タスク一覧

### 1.5 DB クライアント

**ファイル:** `src/db/client.ts`

```typescript
import { createClient, type Client } from "@libsql/client/web";
import type { Env } from "../types/env";

export function createDb(env: Env): Client {
  return createClient({
    url: env.TURSO_URL,
    authToken: env.TURSO_AUTH_TOKEN,
  });
}
```

**注意点:**
- `@libsql/client/web` を使う（`@libsql/client` は Node.js 向けで Workers 非互換）
- Workers はステートレスなので、接続はリクエストごとに生成
- `client.batch()` でトランザクション的な複数文実行が可能

**Done定義:** `createDb` 関数が `@libsql/client/web` でクライアントを生成できる

---

### 1.6 Repository: event-repository

**ファイル:** `src/repositories/event-repository.ts`
**テスト:** `test/repositories/event-repository.test.ts`

**実装するメソッド:**

```typescript
import type { Client } from "@libsql/client/web";

export class EventRepository {
  constructor(private db: Client) {}

  /** イベント一覧取得（フィルタ + カーソルページネーション） */
  async findMany(params: {
    from?: string;
    to?: string;
    notified?: "0" | "1";
    limit: number;
    cursor?: { eventDate: string; id: number };
  }): Promise<{ events: EventRow[]; hasMore: boolean }>;

  /** ID でイベント取得 */
  async findById(id: number): Promise<EventRow | null>;

  /** 複数イベントを一括 upsert（INSERT OR IGNORE） */
  async upsertMany(events: NewEvent[]): Promise<number>;

  /** 通知済みマーク（条件付き UPDATE） */
  async markNotified(id: number): Promise<boolean>;

  /** 未通知イベントを取得（最大 limit 件） */
  async findUnnotified(limit: number): Promise<EventRow[]>;

  /** 複数イベントを一括通知済みマーク（batch 使用） */
  async markNotifiedBatch(ids: number[]): Promise<void>;
}
```

**カーソルページネーション実装の詳細:**

```sql
-- cursor なし
SELECT * FROM law_update_events
WHERE event_date >= ? AND event_date <= ?
  AND (notified_at IS NULL)  -- notified=0 の場合
ORDER BY event_date DESC, id DESC
LIMIT ?

-- cursor あり（event_date:id をデコード）
SELECT * FROM law_update_events
WHERE event_date >= ? AND event_date <= ?
  AND (notified_at IS NULL)
  AND (event_date < ? OR (event_date = ? AND id < ?))
ORDER BY event_date DESC, id DESC
LIMIT ?
```

- `limit + 1` 件取得して `hasMore` を判定
- cursor の encode/decode: `base64("${event_date}:${id}")`

**upsertMany の実装:**

```sql
INSERT OR IGNORE INTO law_update_events
  (dedupe_key, law_id, law_title, event_date, event_type, raw_json, fetch_run_id)
VALUES (?, ?, ?, ?, ?, ?, ?)
```

- `client.batch()` で複数 INSERT を1リクエストにまとめる
- UNIQUE(dedupe_key) により重複は自動スキップ

**テストケース:**
- findMany: フィルタなし、from/to指定、notified指定、カーソルあり
- findMany: limit + hasMore の境界値
- findById: 存在する/しない
- upsertMany: 新規挿入、重複キーでスキップ
- markNotified: 成功、既に通知済み、ID不在
- markNotifiedBatch: 複数件一括

**Done定義:** 全メソッドのユニットテストが通る

---

### 1.7 Repository: kv-repository + fetch-run-repository

**ファイル:**
- `src/repositories/kv-repository.ts`
- `src/repositories/fetch-run-repository.ts`
- `test/repositories/kv-repository.test.ts`
- `test/repositories/fetch-run-repository.test.ts`

#### KvRepository

```typescript
export class KvRepository {
  constructor(private db: Client) {}

  /** 値を取得 */
  async get(key: string): Promise<string | null>;

  /** 値を設定（UPSERT） */
  async set(key: string, value: string): Promise<void>;
}
```

```sql
-- get
SELECT value FROM kv WHERE key = ?

-- set (UPSERT)
INSERT INTO kv (key, value, updated_at) VALUES (?, ?, datetime('now'))
ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
```

#### FetchRunRepository

```typescript
export class FetchRunRepository {
  constructor(private db: Client) {}

  /** 実行ログ作成 */
  async create(params: {
    dateFrom: string;
    dateTo: string;
  }): Promise<{ id: number }>;

  /** 成功マーク */
  async markSuccess(id: number, eventsCount: number): Promise<void>;

  /** 失敗マーク */
  async markFailed(id: number, errorMessage: string): Promise<void>;

  /** 部分成功マーク */
  async markPartial(id: number, eventsCount: number, errorMessage: string): Promise<void>;
}
```

**テストケース:**
- KvRepository: get（存在する/しない）、set（新規/更新）
- FetchRunRepository: create → markSuccess, create → markFailed, create → markPartial

**Done定義:** 全メソッドのユニットテストが通る

---

## DB スキーマ型定義

**ファイル:** `src/db/schema.ts`

Repository で使用する行の型を定義する。

```typescript
export interface EventRow {
  id: number;
  dedupe_key: string;
  law_id: string;
  law_title: string;
  event_date: string;
  event_type: string | null;
  notified_at: string | null;
  raw_json: string | null;
  fetch_run_id: number | null;
  created_at: string;
}

export interface NewEvent {
  dedupe_key: string;
  law_id: string;
  law_title: string;
  event_date: string;
  event_type: string | null;
  raw_json: string | null;
  fetch_run_id: number;
}

export interface FetchRunRow {
  id: number;
  started_at: string;
  finished_at: string | null;
  status: "running" | "success" | "partial" | "failed";
  date_from: string;
  date_to: string;
  events_count: number;
  error_message: string | null;
  created_at: string;
}

export interface KvRow {
  key: string;
  value: string;
  updated_at: string;
}
```

---

## テストヘルパー

**ファイル:** `test/helpers/test-db.ts`

テスト用のインメモリ DB セットアップヘルパー。

```typescript
import { createClient } from "@libsql/client/web";

export async function createTestDb() {
  // @cloudflare/vitest-pool-workers 環境では
  // env.DB 等を使うか、テスト用 Turso を使う
  // 具体的な方法は vitest.config.ts の設定に依存
}
```

**注意:** `@cloudflare/vitest-pool-workers` でのDB接続テスト方法は、
実際の環境で確認しながら調整が必要。ローカル libSQL を使えるなら最も簡単。

---

## 成果物

```
src/
├── db/
│   ├── client.ts
│   └── schema.ts
├── repositories/
│   ├── event-repository.ts
│   ├── kv-repository.ts
│   └── fetch-run-repository.ts
test/
├── repositories/
│   ├── event-repository.test.ts
│   ├── kv-repository.test.ts
│   └── fetch-run-repository.test.ts
└── helpers/
    └── test-db.ts
```

## 他エージェントとの依存関係

| 依存する成果物 | 提供元 |
|-------------|-------|
| `src/types/env.ts` | Agent A (1.2) — **ブロッカー** |
| `001_init.sql` のスキーマ知識 | Agent A (1.1) |

| 提供する成果物 | 依存するエージェント |
|-------------|-----------------|
| `event-repository.ts` | Agent E (3.2 FetchService), Agent F (3.5 NotifyService), Agent G (4.3), Agent H (4.4) |
| `kv-repository.ts` | Agent E (3.2 FetchService) |
| `fetch-run-repository.ts` | Agent E (3.2 FetchService) |
| `src/db/schema.ts` | Agent E, F, G, H（型参照） |

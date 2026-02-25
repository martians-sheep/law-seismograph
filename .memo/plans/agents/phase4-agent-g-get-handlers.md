# Phase 4 - Agent G: GET系ハンドラ

## 担当: Agent G（Agent H と並列実行）

## 目標
GET /health と GET /events が動作し、認証・バリデーション・ページネーションが正しく機能する状態。

## 前提
- Phase 0-3 完了済み
- **ルーター定義（4.1）が先行完了していること**
- 以下のモジュールが利用可能:
  - `src/types/api.ts` (Agent A)
  - `src/types/env.ts` (Agent A)
  - `src/repositories/event-repository.ts` (Agent B)
  - `src/db/schema.ts` (Agent B)
  - `src/db/client.ts` (Agent B)
  - `src/middleware/auth.ts` (Agent C)
  - `src/middleware/error-handler.ts` (Agent C)
  - `src/lib/date.ts` (Agent D)

## 先行タスク: 4.1 ルーター定義

**注意:** このタスクは Agent G または Agent H のどちらかが最初に実施する。
Agent H と調整し、重複しないようにすること。

**ファイル:** `src/router.ts`

```typescript
import { Hono } from "hono";
import type { Env } from "./types/env";
import { authMiddleware } from "./middleware/auth";
import { errorHandler } from "./middleware/error-handler";

type HonoEnv = { Bindings: Env };

const app = new Hono<HonoEnv>();

// グローバルミドルウェア
app.onError(errorHandler);
app.use("*", authMiddleware);

// --- Routes ---
// GET /health (Agent G)
// GET /events (Agent G)
// POST /events/:id/mark-notified (Agent H)
// POST /run/fetch (Agent H)
// POST /run/notify (Agent H)
// POST /admin/migrate (Agent H or separate)

export default app;
```

**ファイル:** `src/index.ts`（更新）

```typescript
import app from "./router";
import type { Env } from "./types/env";

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    // Phase 4 batch / 別タスクで実装
  },
};
```

---

## タスク一覧

### 4.2 GET /health

**ファイル:** `src/handlers/health.ts`
**テスト:** `test/handlers/health.test.ts`

**仕様:**
- 認証不要
- レスポンス: `200 { "status": "ok", "timestamp": "ISO8601" }`

```typescript
import { Hono } from "hono";
import type { Env } from "../types/env";

type HonoEnv = { Bindings: Env };

export const healthRoutes = new Hono<HonoEnv>();

healthRoutes.get("/health", (c) => {
  return c.json({
    status: "ok" as const,
    timestamp: new Date().toISOString(),
  });
});
```

**テストケース:**
- 200 が返る
- `status` が `"ok"`
- `timestamp` が ISO8601 形式
- 認証ヘッダーなしでもアクセス可能

**Done定義:** テスト通過

---

### 4.3 GET /events（カーソルページネーション付き）

**ファイル:** `src/handlers/events.ts`（GET部分）
**テスト:** `test/handlers/events.test.ts`

**仕様:**

```
GET /events?from=20260101&to=20260224&notified=0&limit=20&cursor=abc123
```

**クエリパラメータ:**

| パラメータ | 型 | デフォルト | バリデーション |
|-----------|---|----------|-------------|
| `from` | string | なし | YYYYMMDD形式 |
| `to` | string | なし | YYYYMMDD形式 |
| `notified` | "0" \| "1" | なし | "0" or "1" のみ |
| `limit` | number | 20 | 1〜100 |
| `cursor` | string | なし | base64デコード可能 |

**バリデーション処理:**

```typescript
import { isValidYYYYMMDD } from "../lib/date";
import { validationError } from "../middleware/error-handler";

function validateEventsQuery(c: Context): EventsQuery {
  const from = c.req.query("from");
  const to = c.req.query("to");
  const notified = c.req.query("notified");
  const limitStr = c.req.query("limit");
  const cursor = c.req.query("cursor");

  if (from && !isValidYYYYMMDD(from)) {
    throw validationError("Parameter 'from' must be YYYYMMDD format");
  }
  if (to && !isValidYYYYMMDD(to)) {
    throw validationError("Parameter 'to' must be YYYYMMDD format");
  }
  if (notified && notified !== "0" && notified !== "1") {
    throw validationError("Parameter 'notified' must be 0 or 1");
  }

  const limit = limitStr ? parseInt(limitStr, 10) : 20;
  if (isNaN(limit) || limit < 1 || limit > 100) {
    throw validationError("Parameter 'limit' must be between 1 and 100");
  }

  return { from, to, notified, limit, cursor };
}
```

**カーソル encode/decode:**

```typescript
/** cursor → { eventDate, id } */
function decodeCursor(cursor: string): { eventDate: string; id: number } | null {
  try {
    const decoded = atob(cursor);  // Workers で使用可能
    const [eventDate, idStr] = decoded.split(":");
    const id = parseInt(idStr, 10);
    if (!isValidYYYYMMDD(eventDate) || isNaN(id)) return null;
    return { eventDate, id };
  } catch {
    return null;
  }
}

/** { eventDate, id } → cursor */
function encodeCursor(eventDate: string, id: number): string {
  return btoa(`${eventDate}:${id}`);
}
```

**ハンドラ実装:**

```typescript
eventsRoutes.get("/events", async (c) => {
  const query = validateEventsQuery(c);
  const db = createDb(c.env);
  const eventRepo = new EventRepository(db);

  // カーソルデコード
  let cursorData: { eventDate: string; id: number } | undefined;
  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    if (!decoded) {
      throw validationError("Invalid cursor format");
    }
    cursorData = decoded;
  }

  // Repository に委譲
  const result = await eventRepo.findMany({
    from: query.from,
    to: query.to,
    notified: query.notified,
    limit: query.limit,
    cursor: cursorData,
  });

  // next_cursor 生成
  let nextCursor: string | null = null;
  if (result.hasMore && result.events.length > 0) {
    const last = result.events[result.events.length - 1];
    nextCursor = encodeCursor(last.event_date, last.id);
  }

  // raw_json は一覧では返さない（データ量削減）
  const events = result.events.map(({ raw_json, ...rest }) => rest);

  return c.json({
    events,
    next_cursor: nextCursor,
    has_more: result.hasMore,
  });
});
```

**テストケース:**

| # | ケース | 期待結果 |
|---|--------|---------|
| 1 | パラメータなし | 全件（limit 20）取得、200 |
| 2 | from/to 指定 | 範囲内のイベントのみ |
| 3 | notified=0 | 未通知のみ |
| 4 | notified=1 | 通知済みのみ |
| 5 | limit=5 | 5件取得 |
| 6 | cursor 指定 | カーソル以降のイベント |
| 7 | 次ページあり | has_more=true, next_cursor あり |
| 8 | 最終ページ | has_more=false, next_cursor=null |
| 9 | from が不正 | 400 VALIDATION_ERROR |
| 10 | limit=0 | 400 VALIDATION_ERROR |
| 11 | limit=101 | 400 VALIDATION_ERROR |
| 12 | cursor が不正 | 400 VALIDATION_ERROR |
| 13 | 認証なし | 401 UNAUTHORIZED |
| 14 | イベント0件 | events=[], has_more=false |

**Done定義:** 全テストケースが通る

---

## 成果物

```
src/
├── router.ts              # ルーター定義（4.1 — Agent G or H が担当）
├── handlers/
│   ├── health.ts          # GET /health
│   └── events.ts          # GET /events（POST mark-notified は Agent H が追加）
test/
└── handlers/
    ├── health.test.ts
    └── events.test.ts
```

## 他エージェントとの依存関係

| 依存する成果物 | 提供元 |
|-------------|-------|
| `src/types/api.ts` | Agent A (1.3) |
| `src/repositories/event-repository.ts` | Agent B (1.6) |
| `src/middleware/auth.ts` | Agent C (2.1) |
| `src/middleware/error-handler.ts` | Agent C (2.2) |
| `src/lib/date.ts` (`isValidYYYYMMDD`) | Agent D (2.3) |
| `src/db/client.ts` | Agent B (1.5) |

| 提供する成果物 | 依存するエージェント |
|-------------|-----------------|
| `src/router.ts` (4.1) | **Agent H** — ルーターにルートを追加 |
| `src/handlers/events.ts` | Agent H — 同ファイルに POST ハンドラを追加 |

**重要:**
- `src/router.ts` は Agent G と Agent H が共同で編集するファイル
- Agent G がルーター骨格 + GET ルートを定義し、Agent H が POST ルートを追加する
- **ファイルの競合に注意**: Agent G が先に完成させ、Agent H がそこに追加する流れが望ましい

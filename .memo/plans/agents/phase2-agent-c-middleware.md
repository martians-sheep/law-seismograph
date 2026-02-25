# Phase 2 - Agent C: ミドルウェア

## 担当: Agent C（Phase 1 の Agent A, B / Phase 2 の Agent D と並列実行）

## 目標
認証・エラーハンドリングのミドルウェアが Hono のミドルウェア形式で実装され、テストが通る状態。

## 前提
- Phase 0 完了済み（Hono がインストール済み）
- Phase 1 とは独立して並列実行可能
- Agent A の `src/types/env.ts` を参照するが、Env 型の構造は既知（API_KEY フィールド）

## タスク一覧

### 2.1 認証ミドルウェア

**ファイル:** `src/middleware/auth.ts`
**テスト:** `test/middleware/auth.test.ts`

**仕様:**
- `X-API-Key` ヘッダーの値を `env.API_KEY` と比較
- `/health` パスのみ認証スキップ
- Hono の `MiddlewareHandler` 形式で実装

```typescript
import { createMiddleware } from "hono/factory";
import type { Env } from "../types/env";

type HonoEnv = { Bindings: Env };

export const authMiddleware = createMiddleware<HonoEnv>(async (c, next) => {
  // /health は認証不要
  if (c.req.path === "/health") {
    return next();
  }

  const apiKey = c.req.header("X-API-Key");
  if (!apiKey || apiKey !== c.env.API_KEY) {
    return c.json(
      { error: { code: "UNAUTHORIZED", message: "Invalid API key" } },
      401
    );
  }

  return next();
});
```

**テストケース:**
- `/health` → 認証なしで next() が呼ばれる
- 有効な API キー → next() が呼ばれる
- API キーなし → 401 `UNAUTHORIZED`
- 不正な API キー → 401 `UNAUTHORIZED`
- 空文字の API キー → 401 `UNAUTHORIZED`

**Done定義:** 全テストケースが通る

---

### 2.2 エラーハンドリングミドルウェア

**ファイル:** `src/middleware/error-handler.ts`
**テスト:** `test/middleware/error-handler.test.ts`

**仕様:**
- 未キャッチの例外を統一された JSON 形式でレスポンス
- 既知のエラー型 → 対応する HTTP Status
- 未知のエラー → 500 `INTERNAL_ERROR`
- エラーメッセージにスタックトレースや内部情報を含めない（本番時）

```typescript
import { type Context } from "hono";
import { HTTPException } from "hono/http-exception";

/** アプリケーションエラー（ハンドラから throw する） */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
  }
}

/** Hono の onError ハンドラとして使用 */
export function errorHandler(err: Error, c: Context): Response {
  if (err instanceof AppError) {
    return c.json(
      { error: { code: err.code, message: err.message } },
      err.statusCode as any
    );
  }

  if (err instanceof HTTPException) {
    return c.json(
      { error: { code: "HTTP_ERROR", message: err.message } },
      err.status
    );
  }

  // 未知のエラー
  console.error("Unhandled error:", err);
  return c.json(
    { error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
    500
  );
}
```

**よく使う AppError のファクトリ関数も提供:**

```typescript
export function notFound(message: string): AppError {
  return new AppError("NOT_FOUND", 404, message);
}

export function validationError(message: string): AppError {
  return new AppError("VALIDATION_ERROR", 400, message);
}

export function egovApiError(message: string): AppError {
  return new AppError("EGOV_API_ERROR", 502, message);
}
```

**テストケース:**
- AppError("NOT_FOUND", 404, ...) → 404 JSON
- AppError("VALIDATION_ERROR", 400, ...) → 400 JSON
- AppError("EGOV_API_ERROR", 502, ...) → 502 JSON
- 一般的な Error → 500 INTERNAL_ERROR
- エラーレスポンスの JSON 構造が `{ error: { code, message } }` 形式

**Done定義:** 全テストケースが通り、エラーレスポンス形式が統一されている

---

## 成果物

```
src/
└── middleware/
    ├── auth.ts
    └── error-handler.ts
test/
└── middleware/
    ├── auth.test.ts
    └── error-handler.test.ts
```

## 他エージェントとの依存関係

| 依存する成果物 | 提供元 |
|-------------|-------|
| `src/types/env.ts`（Env.API_KEY） | Agent A (1.2) — 構造は既知なので並列実行可能 |

| 提供する成果物 | 依存するエージェント |
|-------------|-----------------|
| `auth.ts` | Phase 4 Agent G/H（ルーターでミドルウェア適用） |
| `error-handler.ts` + `AppError` | Phase 3 Agent E/F（サービスからエラーを throw）、Phase 4 Agent G/H |

**注意:**
- `AppError` クラスと `errorHandler` は Phase 3-4 の多くのモジュールで使用されるため、
  インターフェースを安定させること
- `notFound()`, `validationError()` 等のファクトリ関数は利便性のために提供するが、
  直接 `new AppError(...)` も許容する

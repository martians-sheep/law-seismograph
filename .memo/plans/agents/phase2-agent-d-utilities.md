# Phase 2 - Agent D: ユーティリティ

## 担当: Agent D（Phase 1 の Agent A, B / Phase 2 の Agent C と並列実行）

## 目標
日付処理・Result型・構造化ログの共通ユーティリティが実装され、ユニットテストが通る状態。

## 前提
- Phase 0 完了済み
- Phase 1 とは独立して並列実行可能
- 他の型定義への依存なし

## タスク一覧

### 2.3 日付ユーティリティ

**ファイル:** `src/lib/date.ts`
**テスト:** `test/lib/date.test.ts`

**実装する関数:**

```typescript
/** YYYYMMDD 形式のバリデーション */
export function isValidYYYYMMDD(s: string): boolean;

/** YYYYMMDD → Date オブジェクト変換 */
export function parseYYYYMMDD(s: string): Date;

/** Date → YYYYMMDD 文字列変換 */
export function formatYYYYMMDD(d: Date): string;

/** 日付に n 日加算（YYYYMMDD → YYYYMMDD） */
export function addDays(dateStr: string, n: number): string;

/** from〜to の日付範囲を YYYYMMDD 配列で返す（両端含む） */
export function dateRange(from: string, to: string): string[];

/** 今日の日付を YYYYMMDD で返す（UTC基準） */
export function today(): string;

/** デフォルト開始日（today - 7日） */
export function getDefaultStartDate(): string;

/** 3ヶ月制限ガード: 90日超なら today - 89 に調整 */
export function clampStartDate(startDate: string): { date: string; wasClamped: boolean };
```

**テストケース:**

| 関数 | テスト内容 |
|------|-----------|
| `isValidYYYYMMDD` | 正常値("20260224"), 不正値("2026-02-24", "20261301", "abc", "") |
| `parseYYYYMMDD` | 正常変換, 月末(20260228, 20260229考慮) |
| `formatYYYYMMDD` | Date → "YYYYMMDD" |
| `addDays` | +1, -1, 月跨ぎ, 年跨ぎ |
| `dateRange` | 同日(1要素), 3日間(3要素), from > to(空配列) |
| `today` | 8文字, YYYYMMDD形式 |
| `getDefaultStartDate` | today - 7日 |
| `clampStartDate` | 89日以内(そのまま), 90日超(clamp + wasClamped=true) |

**Done定義:** 全テストケースが通る（境界値含む）

---

### 2.4 Result型

**ファイル:** `src/lib/result.ts`
**テスト:** `test/lib/result.test.ts`

**実装:**

```typescript
export type Result<T, E = Error> =
  | { ok: true; value: T }
  | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

/** Result が ok かどうかを型ガード付きで判定 */
export function isOk<T, E>(result: Result<T, E>): result is { ok: true; value: T } {
  return result.ok;
}

/** Result が err かどうかを型ガード付きで判定 */
export function isErr<T, E>(result: Result<T, E>): result is { ok: false; error: E } {
  return !result.ok;
}
```

**テストケース:**
- `ok(42)` → `{ ok: true, value: 42 }`
- `err(new Error("fail"))` → `{ ok: false, error: Error }`
- `isOk` / `isErr` の型ガード動作確認
- 型推論が正しく動作するか（コンパイル時チェック）

**Done定義:** テスト通過、型推論が正しい

---

### 2.5 構造化ログ

**ファイル:** `src/lib/logger.ts`
**テスト:** `test/lib/logger.test.ts`

**仕様:**
- `console.log` ベースの構造化ログ（Workers では console.log が Cloudflare のログに流れる）
- JSON 形式で出力
- **秘密情報マスキング**: 特定キーの値を自動的に `***` に置換

```typescript
type LogLevel = "info" | "warn" | "error";

/** マスキング対象のキー名（大文字小文字不問） */
const SENSITIVE_KEYS = [
  "authorization",
  "x-api-key",
  "api_key",
  "apikey",
  "auth_token",
  "authtoken",
  "turso_auth_token",
  "slack_webhook_url",
  "password",
  "secret",
  "token",
];

export function createLogger(context?: Record<string, unknown>) {
  return {
    info(message: string, data?: Record<string, unknown>): void;
    warn(message: string, data?: Record<string, unknown>): void;
    error(message: string, data?: Record<string, unknown>): void;
  };
}
```

**出力形式:**

```json
{
  "level": "info",
  "message": "Fetch completed",
  "timestamp": "2026-02-24T12:00:00.000Z",
  "data": { "events_count": 3, "date_from": "20260220" },
  "context": { "request_id": "abc123" }
}
```

**マスキング処理:**
- `data` オブジェクトのキーを再帰的に走査
- `SENSITIVE_KEYS` に含まれるキー → 値を `"***"` に置換
- ネストされたオブジェクトも対象

**テストケース:**
- info/warn/error が正しいレベルで出力される
- `data` に `api_key: "secret123"` → マスキングされて `"***"` になる
- ネストされたオブジェクト内の秘密情報もマスキング
- `SENSITIVE_KEYS` 以外のキーはマスキングされない
- context が出力に含まれる

**Done定義:** 全テスト通過、秘密情報がログに含まれないことを確認

---

## 成果物

```
src/
└── lib/
    ├── date.ts
    ├── result.ts
    └── logger.ts
test/
└── lib/
    ├── date.test.ts
    ├── result.test.ts
    └── logger.test.ts
```

## 他エージェントとの依存関係

| 依存する成果物 | 提供元 |
|-------------|-------|
| なし | — |

| 提供する成果物 | 依存するエージェント |
|-------------|-----------------|
| `date.ts` | Agent E (3.2 FetchService — dateRange, addDays, clampStartDate) |
| `result.ts` | Agent E (3.2 FetchService), Agent F (3.5 NotifyService) |
| `logger.ts` | Phase 3-4 の全エージェント |

**注意:**
- `date.ts` の関数シグネチャは FetchService のロジックに直接影響するため、
  インターフェースを変更する場合は Agent E に通知が必要
- `clampStartDate` は3ヶ月制限ガードとして batch 処理で重要

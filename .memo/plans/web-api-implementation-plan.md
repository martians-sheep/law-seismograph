# Web API 実装計画（詳細版）

> 基盤: [implementation-plan.md](./implementation-plan.md) のアーキテクチャに準拠
> 対象: `web.md` の要件（MVP Web API）

---

## 全体フェーズ概要

| フェーズ | 内容 | 並列可否 | 見積タスク数 |
|---------|------|---------|------------|
| Phase 0 | プロジェクト初期化・開発環境構築 | 一部並列可 | 5 |
| Phase 1 | データ層（DB スキーマ・Repository・型定義） | 並列可 | 7 |
| Phase 2 | 共通基盤（ミドルウェア・ユーティリティ） | 並列可 | 5 |
| Phase 3 | コアサービス（FetchService / NotifyService） | 一部並列可 | 6 |
| Phase 4 | Web API ハンドラ実装 | 並列可 | 6 |
| Phase 5 | 結合テスト・デプロイ | 順次 | 5 |

---

## Phase 0: プロジェクト初期化・開発環境構築

### 目標
`npx wrangler dev` でローカル起動でき、`npx vitest` が空テストで通る状態。

### タスク一覧

| # | タスク | 詳細 | Done定義 | 並列 |
|---|--------|------|---------|------|
| 0.1 | package.json 作成 + 依存パッケージインストール | `hono`, `@libsql/client`, `vitest`, `@cloudflare/vitest-pool-workers`, `wrangler`, `typescript` 等 | `npm install` が成功する | - |
| 0.2 | tsconfig.json 作成 | `strict: true`, `target: ES2022`, `module: ES2022`, `moduleResolution: bundler`, Workers互換設定 | `npx tsc --noEmit` がエラー0 | 0.1後 |
| 0.3 | wrangler.toml 作成 | `name`, `main`, `compatibility_date`, `[triggers] crons`, `[vars]` | `npx wrangler dev` で起動する | 0.1後 |
| 0.4 | vitest.config.ts 作成 | `@cloudflare/vitest-pool-workers` の設定 | `npx vitest run` がpassする（空テスト） | 0.1後 |
| 0.5 | src/index.ts エントリポイント（スケルトン） | `export default { fetch, scheduled }` の最小構成 | `npx wrangler dev` でリクエスト受付可能 | 0.2, 0.3後 |

### 並列化ポイント
- **0.2 / 0.3 / 0.4** は 0.1 完了後に3つ同時着手可能

---

## Phase 1: データ層（DB スキーマ・Repository・型定義）

### 目標
Turso に接続し、3テーブルのCRUD操作が型安全にでき、ユニットテストが通る状態。

### タスク一覧

| # | タスク | 詳細 | Done定義 | 並列グループ |
|---|--------|------|---------|------------|
| 1.1 | マイグレーション SQL 作成 | `src/db/migrations/001_init.sql` — kv, fetch_runs, law_update_events の3テーブル + インデックス | SQLファイルが完成し、ローカルlibSQLで実行成功 | **A** |
| 1.2 | 型定義: Env | `src/types/env.ts` — `TURSO_URL`, `TURSO_AUTH_TOKEN`, `API_KEY`, `SLACK_WEBHOOK_URL`, `ENVIRONMENT` | 型定義ファイルが存在し、コンパイルが通る | **A** |
| 1.3 | 型定義: API リクエスト/レスポンス | `src/types/api.ts` — `EventsQuery`, `EventResponse`, `RunFetchResponse`, `ErrorResponse` 等 | 型定義ファイルが完成 | **A** |
| 1.4 | 型定義: e-Gov API（仮） | `src/types/egov.ts` — `EgovLawUpdate`, `EgovApiResponse` 等（仮IF、要確認箇所を明記） | 型定義ファイルが完成、`// TODO: confirm` コメント付き | **A** |
| 1.5 | DB クライアント | `src/db/client.ts` — `createDb(env: Env)` 関数 | `@libsql/client/web` でクライアント生成できる | **B** (1.2後) |
| 1.6 | Repository: event-repository | `src/repositories/event-repository.ts` — `findMany`, `findById`, `upsertMany`, `markNotified` + テスト | CRUD操作のユニットテストが通る | **B** (1.5後) |
| 1.7 | Repository: kv-repository + fetch-run-repository | `src/repositories/` — `get`/`set` + `create`/`markSuccess`/`markFailed` + テスト | ユニットテストが通る | **B** (1.5後) |

### 並列化ポイント（Agent Teams 分担）

```
┌─ Agent A: 型定義・スキーマ ────────────────────┐
│  1.1 マイグレーションSQL                        │
│  1.2 Env型定義                                  │
│  1.3 API型定義                                  │
│  1.4 e-Gov型定義（仮）                          │
└────────────────────────────────────────────────┘

┌─ Agent B: DB接続・Repository ──────────────────┐
│  1.5 DBクライアント（1.2 完了待ち）              │
│  1.6 event-repository + テスト                  │
│  1.7 kv-repository + fetch-run-repository + テスト │
└────────────────────────────────────────────────┘
```

- **Agent A** と **Agent B** の作業を並列実行可能
- Agent B は 1.2（Env型）の完了後に 1.5 に着手
- 1.6 と 1.7 は 1.5 完了後に並列着手可能

---

## Phase 2: 共通基盤（ミドルウェア・ユーティリティ）

### 目標
認証・エラーハンドリング・ログ・日付処理が共通化され、Phase 3-4 の実装にすぐ使える状態。

### タスク一覧

| # | タスク | 詳細 | Done定義 | 並列グループ |
|---|--------|------|---------|------------|
| 2.1 | 認証ミドルウェア | `src/middleware/auth.ts` — `X-API-Key` ヘッダ検証、`/health` 除外。Honoのmiddleware形式 | 不正キーで401、正常キーでnext()、テスト通過 | **C** |
| 2.2 | エラーハンドリングミドルウェア | `src/middleware/error-handler.ts` — 共通エラーレスポンス形式、エラーコードマッピング | 未知の例外が統一JSON形式で返る、テスト通過 | **C** |
| 2.3 | 日付ユーティリティ | `src/lib/date.ts` — `dateRange`, `addDays`, `formatYYYYMMDD`, `parseYYYYMMDD`, YYYYMMDD バリデーション | ユニットテスト通過（境界値含む） | **D** |
| 2.4 | Result型 | `src/lib/result.ts` — `Result<T, E>` 型（`ok`/`err` ファクトリ） | 型定義が完成、使用例のテスト通過 | **D** |
| 2.5 | 構造化ログ | `src/lib/logger.ts` — `console.log` ベースの構造化ログ（JSON形式）、秘密情報マスキング | ログ出力にシークレットが含まれないテスト通過 | **D** |

### 並列化ポイント（Agent Teams 分担）

```
┌─ Agent C: ミドルウェア ─────────────────────────┐
│  2.1 認証ミドルウェア                            │
│  2.2 エラーハンドリングミドルウェア                │
└────────────────────────────────────────────────┘

┌─ Agent D: ユーティリティ ──────────────────────────┐
│  2.3 日付ユーティリティ                           │
│  2.4 Result型                                    │
│  2.5 構造化ログ                                   │
└────────────────────────────────────────────────┘
```

- **Phase 1 と Phase 2 は完全に並列実行可能**（依存関係なし）
- Agent C / Agent D で分担
- つまり **Phase 1 の Agent A/B + Phase 2 の Agent C/D = 最大4並列** が可能

---

## Phase 3: コアサービス（FetchService / NotifyService）

### 目標
e-Gov API からの増分取得と Slack 通知の一連フローが動作する状態。

### 前提
Phase 1（Repository） + Phase 2（ミドルウェア・ユーティリティ）が完了していること。

### タスク一覧

| # | タスク | 詳細 | Done定義 | 並列グループ |
|---|--------|------|---------|------------|
| 3.1 | e-Gov API v2 クライアント | `src/services/egov-client.ts` — `getUpdatedLaws(date)`, リトライ（exponential backoff, 最大3回）, タイムアウト(10s) | モックHTTPでリトライ・パースのテスト通過 | **E** |
| 3.2 | FetchService | `src/services/fetch-service.ts` — 日付ループ → e-Gov取得 → upsert → fetch_runs記録, 部分成功対応, 3ヶ月制限ガード | 日付範囲取得・部分成功・制限ガードのテスト通過 | **E** (3.1後) |
| 3.3 | SlackNotifier | `src/notifications/slack-notifier.ts` — Webhook POST, メッセージフォーマット, `Notifier` インターフェース実装 | Slack形式のJSONが正しく構築され、テスト通過 | **F** |
| 3.4 | Notifier インターフェース | `src/notifications/notifier.ts` — `send(message)`, `sendAlert(message)` | インターフェースが定義され、SlackNotifierが実装 | **F** |
| 3.5 | NotifyService | `src/notifications/notify-service.ts` → `src/services/notify-service.ts` — 未通知イベント取得 → 通知 → notified_at 更新, 二重通知防止 | 通知フロー全体のテスト通過（モック使用） | **F** (3.3, 3.4後) |
| 3.6 | DB スキーマ型 | `src/db/schema.ts` — テーブル行の型定義（Repository で使用） | 型が Repository と整合しコンパイル通過 | **E** or **F** |

### 並列化ポイント（Agent Teams 分担）

```
┌─ Agent E: データ取得パイプライン ───────────────┐
│  3.1 e-Gov API v2 クライアント                   │
│  3.2 FetchService（3.1 完了後）                  │
│  3.6 DB スキーマ型（どちらかで対応）              │
└────────────────────────────────────────────────┘

┌─ Agent F: 通知パイプライン ────────────────────┐
│  3.3 SlackNotifier                              │
│  3.4 Notifier インターフェース                    │
│  3.5 NotifyService（3.3, 3.4 完了後）            │
└────────────────────────────────────────────────┘
```

- **Agent E（取得系）** と **Agent F（通知系）** で完全に並列実行可能
- それぞれのグループ内は順次実行

---

## Phase 4: Web API ハンドラ実装

### 目標
全6エンドポイントが動作し、認証・バリデーション・ページネーションが正しく機能する状態。

### 前提
Phase 1-3 が完了していること。

### タスク一覧

| # | タスク | 詳細 | Done定義 | 並列グループ |
|---|--------|------|---------|------------|
| 4.1 | ルーター定義 | `src/router.ts` — Hono の Router 設定、ミドルウェア適用（auth: `/health`以外, error-handler: 全体） | ルーティングテーブルが定義され、ミドルウェアが正しく適用される | 最初に実施 |
| 4.2 | GET /health | `src/handlers/health.ts` — `{ status: "ok", timestamp }` を返す。認証不要。 | 200でJSONが返る | **G** |
| 4.3 | GET /events | `src/handlers/events.ts` — `from`, `to`, `notified`, `limit`, `cursor` パラメータ。カーソルページネーション（base64複合カーソル）。バリデーション（YYYYMMDD形式、limit上限100） | フィルタ・ページネーションが正しく動作し、バリデーションエラーで400が返る | **G** |
| 4.4 | POST /events/:id/mark-notified | `src/handlers/events.ts` — 指定IDの `notified_at` を更新。存在しないIDで404。 | 正常時200、不在時404、テスト通過 | **H** |
| 4.5 | POST /run/fetch | `src/handlers/run.ts` — FetchService.execute() を呼び出し。オプショナルbody `{ from, to }` | FetchServiceの結果がJSONで返る。バリデーションエラー時400 | **H** |
| 4.6 | POST /run/notify | `src/handlers/run.ts` — NotifyService.execute() を呼び出し | NotifyServiceの結果がJSONで返る | **H** |

### 並列化ポイント（Agent Teams 分担）

```
┌─ Agent G: 参照系ハンドラ ──────────────────────┐
│  4.2 GET /health                                │
│  4.3 GET /events（カーソルページネーション含む）   │
└────────────────────────────────────────────────┘

┌─ Agent H: 更新・実行系ハンドラ ──────────────────┐
│  4.4 POST /events/:id/mark-notified             │
│  4.5 POST /run/fetch                            │
│  4.6 POST /run/notify                           │
└────────────────────────────────────────────────┘
```

- 4.1（ルーター定義）を先に完了させ、**Agent G / Agent H で並列実行**
- GET /events はカーソルページネーション実装が最も複雑（工数大）

---

## Phase 5: 結合テスト・デプロイ

### 目標
全エンドポイントの結合テストが通り、本番環境にデプロイされて `/health` が応答する状態。

### 前提
Phase 0-4 が完了していること。

### タスク一覧

| # | タスク | 詳細 | Done定義 | 順序 |
|---|--------|------|---------|------|
| 5.1 | 結合テスト（Miniflare） | `test/integration/` — 全エンドポイントのE2Eテスト。認証あり/なし、正常系/異常系 | 全テスト通過 | 1番目 |
| 5.2 | scheduled handler 結合テスト | `test/integration/scheduled.test.ts` — Cron発火 → Fetch → Notify の一連フロー | テスト通過 | 1番目（5.1と並列可） |
| 5.3 | GitHub Actions CI/CD | `.github/workflows/deploy.yml` — test → deploy のパイプライン | push to main で自動実行される | 2番目 |
| 5.4 | 本番デプロイ + シークレット設定 | `wrangler secret put` で4つのシークレット設定 → `wrangler deploy` | `/health` が本番で応答する | 3番目 |
| 5.5 | e-Gov API v2 実データ検証 | 実APIでデータ取得 → DB保存 → Slack通知の一連を確認 | 実データで通知まで成功 | 4番目 |

### 並列化ポイント
- 5.1 と 5.2 は並列可能
- 5.3 以降は順次実行

---

## 並列実行サマリ（Agent Teams 全体像）

### Phase 1 + Phase 2（最大4並列）

```
時間軸 ──────────────────────────────────────────────→

Agent A: [1.1 SQL] [1.2 Env型] [1.3 API型] [1.4 e-Gov型]
Agent B:          ──wait 1.2──→ [1.5 DB Client] [1.6 EventRepo] [1.7 KV+FetchRunRepo]
Agent C: [2.1 認証MW] [2.2 エラーMW]
Agent D: [2.3 日付util] [2.4 Result型] [2.5 Logger]
```

### Phase 3（2並列）

```
Agent E: [3.1 e-Gov Client] [3.2 FetchService] [3.6 Schema型]
Agent F: [3.4 Notifier IF] [3.3 SlackNotifier] [3.5 NotifyService]
```

### Phase 4（2並列、ルーター定義後）

```
         [4.1 Router]
Agent G: ──────────→ [4.2 /health] [4.3 GET /events]
Agent H: ──────────→ [4.4 mark-notified] [4.5 /run/fetch] [4.6 /run/notify]
```

### Phase 5（一部並列 → 順次）

```
[5.1 結合テスト] ─┐
[5.2 Cron結合]   ─┼→ [5.3 CI/CD] → [5.4 本番デプロイ] → [5.5 実データ検証]
```

---

## 各エンドポイント詳細設計

### GET /health

```
認証: 不要
レスポンス: 200 { "status": "ok", "timestamp": "ISO8601" }
実装量: 小（5行程度）
```

### GET /events

```
認証: 必要（X-API-Key）
クエリパラメータ:
  - from: YYYYMMDD（オプション）
  - to: YYYYMMDD（オプション）
  - notified: "0" | "1"（オプション）
  - limit: 1-100（デフォルト20）
  - cursor: base64エンコード済み文字列（オプション）

カーソルページネーション実装:
  1. cursor をデコード → { event_date, id }
  2. WHERE条件組み立て:
     - from/to → event_date BETWEEN
     - notified=0 → notified_at IS NULL
     - notified=1 → notified_at IS NOT NULL
     - cursor → (event_date < ? OR (event_date = ? AND id < ?))
  3. ORDER BY event_date DESC, id DESC
  4. LIMIT = limit + 1（has_more判定用）
  5. レスポンス: { events, next_cursor, has_more }

バリデーションエラー:
  - from/to が YYYYMMDD でない → 400 VALIDATION_ERROR
  - limit が 1-100 の範囲外 → 400 VALIDATION_ERROR
  - cursor が不正 → 400 VALIDATION_ERROR

実装量: 大（ページネーション + バリデーション + 動的WHERE構築）
```

### POST /events/:id/mark-notified

```
認証: 必要
パスパラメータ: id (INTEGER)
処理:
  1. eventRepo.findById(id) → 不在なら 404
  2. eventRepo.markNotified(id) → notified_at = now()
  3. 200 { ok: true, id, notified_at }

実装量: 小
```

### POST /run/fetch

```
認証: 必要
ボディ（オプション）: { from?: "YYYYMMDD", to?: "YYYYMMDD" }
処理:
  1. from/to が指定されていれば使用、なければ last_success_date から自動計算
  2. FetchService.execute(from, to) を呼び出し
  3. 200 { ok, run_id, events_count, date_from, date_to }
  4. e-Gov APIエラー時 → 502 EGOV_API_ERROR

実装量: 中（FetchServiceの呼び出し + エラーハンドリング）
```

### POST /run/notify

```
認証: 必要
ボディ: なし
処理:
  1. NotifyService.execute() を呼び出し
  2. 200 { ok, notified_count }

実装量: 小
```

### POST /admin/migrate

```
認証: 必要
処理:
  1. 001_init.sql の内容を実行
  2. 200 { ok: true, message: "Migration completed" }
注意: MVP限定。将来は drizzle-orm 等に移行

実装量: 小
```

---

## エラー設計（共通）

| コード | HTTP Status | トリガー |
|--------|------------|---------|
| `UNAUTHORIZED` | 401 | APIキー不正・未提供 |
| `NOT_FOUND` | 404 | イベントID不在 |
| `VALIDATION_ERROR` | 400 | パラメータ不正（from/to形式、limit範囲等） |
| `EGOV_API_ERROR` | 502 | e-Gov API の障害・タイムアウト |
| `INTERNAL_ERROR` | 500 | 予期しないエラー |

```typescript
// 共通エラーレスポンス形式
interface ErrorResponse {
  error: {
    code: string;
    message: string;
  };
}
```

---

## 依存パッケージ一覧

### 本番

| パッケージ | 用途 |
|-----------|------|
| `hono` | ルーティング・ミドルウェア |
| `@libsql/client` | Turso DB接続（`/web` サブパス使用） |

### 開発

| パッケージ | 用途 |
|-----------|------|
| `wrangler` | Cloudflare Workers CLI |
| `typescript` | 型チェック |
| `vitest` | テストフレームワーク |
| `@cloudflare/vitest-pool-workers` | Workers テスト環境 |
| `@cloudflare/workers-types` | Workers 型定義 |

---

## リスクと対策（Web API 固有）

| リスク | 対策 |
|--------|------|
| カーソルページネーションのバグ（抜け・重複） | 複合カーソル（event_date + id）で一意性保証。結合テストで検証 |
| 大量イベント時のレスポンス遅延 | limit 上限100、インデックス活用、raw_json の返却はオプション化検討 |
| /run/fetch のタイムアウト（Workers 30秒制限） | 日付1日ずつ処理、大量期間は分割実行を案内 |
| APIキー漏洩 | wrangler secret、ログマスキング、HTTPS必須 |
| e-Gov API 仕様の不確定性 | 仮IFで実装し、実API検証フェーズで修正 |

---

## 推奨実行順序（Agent Teams 配置案）

### ステージ1: Phase 0（順次、1エージェント）
- 1人で基盤セットアップ（依存関係が多く並列化の利点少）

### ステージ2: Phase 1 + Phase 2（4エージェント並列）
- **Agent A**: 型定義・スキーマ（1.1, 1.2, 1.3, 1.4）
- **Agent B**: DB接続・Repository（1.5, 1.6, 1.7）※Agent Aの1.2完了待ち
- **Agent C**: ミドルウェア（2.1, 2.2）
- **Agent D**: ユーティリティ（2.3, 2.4, 2.5）

### ステージ3: Phase 3（2エージェント並列）
- **Agent E**: e-Gov Client → FetchService
- **Agent F**: Notifier → SlackNotifier → NotifyService

### ステージ4: Phase 4（2エージェント並列）
- ルーター定義（4.1）を先行実施後：
- **Agent G**: GET系ハンドラ（/health, /events）
- **Agent H**: POST系ハンドラ（mark-notified, /run/fetch, /run/notify）

### ステージ5: Phase 5（順次）
- 結合テスト → CI/CD → デプロイ → 実データ検証

---

## 確認事項（実装開始前に解決推奨）

1. **e-Gov API v2 仕様**: エンドポイント、パラメータ、レスポンス形式
   - 実装は仮IFで進めるが、Phase 5.4 で実データ検証時に修正が必要
2. **Turso プラン**: 無料枠の制限確認
3. **Slack Webhook URL**: 発行済みか確認
4. **Cloudflare アカウント**: Workers 無料枠確認
5. **POST /admin/migrate の扱い**: MVP限定か、将来マイグレーションツールに移行するか

# law-seismograph 実装進捗メモ

**最終更新**: 2026-02-26 17:05 JST

## 完了済みステージ

### Stage 1: Phase 0 - プロジェクト初期化
- package.json, tsconfig.json, wrangler.toml, vitest.config.ts, src/index.ts
- vitest は `~3.2.0` にピン留め（`@cloudflare/vitest-pool-workers` が v4 未対応）

### Stage 2: Phase 1 + Phase 2 - データ層・共通基盤
- **Phase 1 Agent A**: 型定義 + マイグレーション SQL
  - `src/types/env.ts`, `src/types/api.ts`, `src/types/egov.ts`
  - `src/db/migrations/001_init.sql`
- **Phase 1 Agent B**: DB クライアント + Repository
  - `src/db/client.ts`, `src/db/schema.ts`
  - `src/repositories/event-repository.ts`, `kv-repository.ts`, `fetch-run-repository.ts`
- **Phase 2 Agent C**: ミドルウェア
  - `src/middleware/auth.ts`, `src/middleware/error-handler.ts`
- **Phase 2 Agent D**: ユーティリティ
  - `src/lib/date.ts`, `src/lib/result.ts`, `src/lib/logger.ts`

### Stage 3: Phase 3 - コアサービス
- **Agent E**: e-Gov API クライアント + FetchService
  - `src/services/egov-client.ts`, `src/services/fetch-service.ts`
- **Agent F**: 通知パイプライン
  - `src/notifications/notifier.ts`, `src/notifications/slack-notifier.ts`
  - `src/services/notify-service.ts`

### Stage 4: Phase 4 - API エンドポイント
- **Agent G**: Router + GET ハンドラ
  - `src/router.ts`, `src/handlers/health.ts`, `src/handlers/events.ts`
  - `src/index.ts` 更新（router 接続）
- **Agent H**: POST ハンドラ
  - `src/handlers/run.ts`, `src/handlers/mark-notified.ts`

### Stage 5: Phase 5 - 結合テスト・CI/CD（部分完了）
- **5.0 Scheduled handler 実装**
  - `src/index.ts`: scheduled handler に FetchService → NotifyService → エラーアラート の一連フローを実装
- **5.1 結合テスト (Web API)**
  - `test/integration/api.test.ts`: SELF.fetch による E2E テスト（19テスト）
  - ヘルスチェック、認証フロー、バリデーション、ルーティングを検証
- **5.2 結合テスト (Scheduled handler)**
  - `test/integration/scheduled.test.ts`: scheduled handler の統合テスト（6テスト）
  - 正常フロー、部分失敗、空結果、エラーハンドリングを検証
- **5.3 GitHub Actions CI/CD**
  - `.github/workflows/ci.yml`: Test → Build → Deploy パイプライン
- **5.4 package.json scripts 更新**
  - `dev`, `deploy`, `typecheck`, `test`, `test:watch` を追加
- **5.5 vitest.config.ts 更新**
  - Miniflare テスト用バインディング（API_KEY, TURSO_URL 等）を追加

## 現在の状態

- `npx tsc --noEmit`: エラー 0
- `npx vitest run`: **19ファイル 227テスト全パス**
  - ユニットテスト: 17ファイル 202テスト
  - 結合テスト: 2ファイル 25テスト
- リーダーが手動修正した箇所:
  - `test/middleware/error-handler.test.ts`: `res.json()` の `unknown` 型に `as` キャスト追加
  - `test/handlers/mark-notified.test.ts`: 同上
  - `test/handlers/run.test.ts`: 同上

## 残作業

### 5.6 本番デプロイ（ユーザー承認必要）
- Turso DB 作成、マイグレーション実行
- Cloudflare Workers シークレット設定
- `wrangler deploy`

### 5.7 実データ検証（ユーザー承認必要）
- e-Gov API を実際に叩いて動作確認
- レスポンス構造の検証（仮IFとの差分確認）

## 再開手順

1. Turso DB を作成し、`001_init.sql` でマイグレーション実行
2. Cloudflare Workers シークレット設定:
   ```bash
   npx wrangler secret put TURSO_URL
   npx wrangler secret put TURSO_AUTH_TOKEN
   npx wrangler secret put API_KEY
   npx wrangler secret put SLACK_WEBHOOK_URL
   ```
3. `npx wrangler deploy` でデプロイ
4. `/health` エンドポイントで動作確認
5. e-Gov API v2 の実データで検証

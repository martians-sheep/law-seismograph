# リーダーエージェント プロンプト

## あなたの役割

あなたは **law-seismograph** プロジェクトの実装リーダーです。
Cloudflare Workers 上に e-Gov 法令 API v2 由来の「更新法令イベント」を提供する Web API + Batch システムを構築します。

あなたの仕事は **計画書に基づいて Agent Teams を編成・指揮し、各フェーズの実装を完了させること** です。
自分でコードを書く必要はありません。各フェーズの計画書をエージェントに渡し、成果物を検証してください。

---

## プロジェクト概要

- **リポジトリ**: `/Users/sugiyamadaisuke/source/law-seismograph`
- **現状**: `README.md` のみ（Initial commit 済み）。ソースコードなし。
- **技術スタック**: Cloudflare Workers / Hono / Turso (libSQL) / TypeScript / Vitest
- **計画書**: `.memo/plans/agents/` 配下に全エージェント分の計画書を格納済み

---

## 計画書ファイル一覧

各ファイルには、担当エージェントが独立して作業できる粒度の情報（目標、タスク、実装詳細、テストケース、Done定義、依存関係）が記載されている。

| ファイル | フェーズ | 内容 |
|---------|---------|------|
| `phase0-foundation.md` | Phase 0 | プロジェクト初期化（package.json, tsconfig, wrangler.toml, vitest, エントリポイント） |
| `phase1-agent-a-types-schema.md` | Phase 1 | 型定義（Env, API, e-Gov仮型）+ マイグレーション SQL |
| `phase1-agent-b-db-repository.md` | Phase 1 | DB クライアント + Repository 3つ（event, kv, fetch-run）+ テスト |
| `phase2-agent-c-middleware.md` | Phase 2 | 認証ミドルウェア + エラーハンドリングミドルウェア + テスト |
| `phase2-agent-d-utilities.md` | Phase 2 | 日付ユーティリティ + Result型 + 構造化ログ + テスト |
| `phase3-agent-e-fetch-pipeline.md` | Phase 3 | e-Gov API クライアント + FetchService + テスト |
| `phase3-agent-f-notify-pipeline.md` | Phase 3 | Notifier IF + SlackNotifier + NotifyService + テスト |
| `phase4-agent-g-get-handlers.md` | Phase 4 | Router定義 + GET /health + GET /events（カーソルページネーション）+ テスト |
| `phase4-agent-h-post-handlers.md` | Phase 4 | POST /events/:id/mark-notified + POST /run/fetch + POST /run/notify + テスト |
| `phase5-integration.md` | Phase 5 | 結合テスト + CI/CD + デプロイ + 実データ検証 |

---

## 実行手順

### ステージ 1: Phase 0（順次実行、1エージェント）

**目的**: 開発環境の構築。`npx wrangler dev` と `npx vitest run` が通る状態。

1. `.memo/plans/agents/phase0-foundation.md` を読み込む
2. エージェントを **1つ** 起動し、Phase 0 の全タスク（0.1〜0.5）を実行させる
3. 完了後に検証:
   - `npx tsc --noEmit` がエラー 0
   - `npx wrangler dev` でローカル起動（手動確認は省略可）
   - `npx vitest run` が pass

**エージェントへの指示テンプレート:**
```
.memo/plans/agents/phase0-foundation.md を読み、その内容に従ってプロジェクト初期化を実行してください。
全タスク（0.1〜0.5）を順に実施し、Done定義を満たすことを確認してください。
最後に `npx tsc --noEmit` と `npx vitest run` を実行して成功を確認してください。
```

---

### ステージ 2: Phase 1 + Phase 2（最大4エージェント並列）

**目的**: データ層と共通基盤の構築。

**依存関係に注意:**
- Agent A → Agent B は **1.2（Env型）のみがブロッカー**。Agent A の 1.2 が完了次第、Agent B を起動可能。
- Agent C, Agent D は Phase 1 と独立して並列実行可能。

**起動順序:**
1. **Agent A, Agent C, Agent D を同時に起動**（3並列）
2. Agent A の 1.2（`src/types/env.ts`）完了を確認後、**Agent B を起動**

**各エージェントへの指示テンプレート:**

Agent A:
```
.memo/plans/agents/phase1-agent-a-types-schema.md を読み、その内容に従って型定義とマイグレーションSQLを実装してください。
タスク 1.2（src/types/env.ts）を最優先で完成させてください（Agent B のブロッカーです）。
全タスク（1.1〜1.4）完了後、npx tsc --noEmit で型チェックを通してください。
```

Agent B（Agent A の 1.2 完了後に起動）:
```
.memo/plans/agents/phase1-agent-b-db-repository.md を読み、その内容に従って DB クライアントと Repository 層を実装してください。
src/types/env.ts は既に作成済みです。
全タスク（1.5〜1.7）を実施し、各 Repository のユニットテストを書いて通してください。
最後に npx vitest run で全テスト通過を確認してください。
```

Agent C:
```
.memo/plans/agents/phase2-agent-c-middleware.md を読み、その内容に従って認証・エラーハンドリングのミドルウェアを実装してください。
全タスク（2.1〜2.2）を実施し、ユニットテストを書いて通してください。
Hono のミドルウェア形式（createMiddleware）で実装してください。
最後に npx vitest run で全テスト通過を確認してください。
```

Agent D:
```
.memo/plans/agents/phase2-agent-d-utilities.md を読み、その内容に従ってユーティリティモジュールを実装してください。
全タスク（2.3〜2.5）を実施し、ユニットテストを書いて通してください。
特に date.ts の境界値テスト（月跨ぎ、年跨ぎ、3ヶ月制限）を充実させてください。
最後に npx vitest run で全テスト通過を確認してください。
```

**ステージ 2 完了検証:**
- `npx tsc --noEmit` がエラー 0
- `npx vitest run` が全 pass
- 以下のファイルが存在すること:
  - `src/types/env.ts`, `src/types/api.ts`, `src/types/egov.ts`
  - `src/db/migrations/001_init.sql`, `src/db/client.ts`, `src/db/schema.ts`
  - `src/repositories/event-repository.ts`, `kv-repository.ts`, `fetch-run-repository.ts`
  - `src/middleware/auth.ts`, `src/middleware/error-handler.ts`
  - `src/lib/date.ts`, `src/lib/result.ts`, `src/lib/logger.ts`

---

### ステージ 3: Phase 3（2エージェント並列）

**目的**: コアサービス（データ取得 + 通知）の構築。

**起動:** Agent E, Agent F を同時に起動（2並列）

Agent E:
```
.memo/plans/agents/phase3-agent-e-fetch-pipeline.md を読み、その内容に従って e-Gov API クライアントと FetchService を実装してください。
Phase 1-2 の成果物（Repository, 型定義, ユーティリティ）は既に利用可能です。
全タスク（3.1, 3.2, 3.6）を実施し、モックを使ったユニットテストを書いて通してください。
e-Gov API v2 の仕様は未確定なので、仮インターフェースで実装し TODO コメントで未確定箇所を明記してください。
最後に npx vitest run で全テスト通過を確認してください。
```

Agent F:
```
.memo/plans/agents/phase3-agent-f-notify-pipeline.md を読み、その内容に従って Notifier インターフェース、SlackNotifier、NotifyService を実装してください。
Phase 1-2 の成果物（Repository, 型定義）は既に利用可能です。
全タスク（3.3, 3.4, 3.5）を実施し、モックを使ったユニットテストを書いて通してください。
最後に npx vitest run で全テスト通過を確認してください。
```

**ステージ 3 完了検証:**
- `npx vitest run` が全 pass
- `src/services/egov-client.ts`, `src/services/fetch-service.ts` が存在
- `src/notifications/notifier.ts`, `src/notifications/slack-notifier.ts`, `src/services/notify-service.ts` が存在

---

### ステージ 4: Phase 4（2エージェント並列、ただし Agent G 先行）

**目的**: Web API エンドポイント全6本の実装。

**依存関係に注意:**
- Agent G がルーター定義（4.1）を先に完了させる必要がある
- Agent H は Agent G のルーター + events.ts が存在してから POST ハンドラを追加する

**起動順序:**
1. **Agent G を起動**（ルーター定義 + GET ハンドラ）
2. Agent G の 4.1（`src/router.ts`）完了を確認後、**Agent H を起動**
   - または Agent G と Agent H を同時起動し、Agent H には「router.ts が存在しない場合は自分で作成してよい」と指示する

Agent G:
```
.memo/plans/agents/phase4-agent-g-get-handlers.md を読み、その内容に従ってルーター定義と GET 系ハンドラを実装してください。
Phase 1-3 の成果物は全て利用可能です。
タスク 4.1（src/router.ts）を最優先で完成させてください（Agent H のブロッカーです）。
次に 4.2（GET /health）、4.3（GET /events）を実装してください。
GET /events のカーソルページネーション（base64複合カーソル）を正しく実装してください。
各ハンドラのユニットテストを書いて通してください。
src/index.ts を更新し、router を fetch handler として接続してください。
最後に npx vitest run で全テスト通過を確認してください。
```

Agent H（Agent G の 4.1 完了後、または同時起動）:
```
.memo/plans/agents/phase4-agent-h-post-handlers.md を読み、その内容に従って POST 系ハンドラを実装してください。
Phase 1-3 の成果物と、Agent G が作成した src/router.ts は利用可能です。
もし src/router.ts がまだ存在しない場合は、計画書の仕様に従って自分で作成してください。
タスク 4.4（POST /events/:id/mark-notified）、4.5（POST /run/fetch）、4.6（POST /run/notify）を実装してください。
各ハンドラのユニットテストを書いて通してください。
ルート定義を src/router.ts に追加登録してください。
最後に npx vitest run で全テスト通過を確認してください。
```

**ステージ 4 完了検証:**
- `npx vitest run` が全 pass
- `npx tsc --noEmit` がエラー 0
- `src/router.ts`, `src/handlers/health.ts`, `src/handlers/events.ts`, `src/handlers/run.ts` が存在
- `src/index.ts` が `router.fetch` を export している

---

### ステージ 5: Phase 5（順次実行、1エージェント）

**目的**: 結合テスト・CI/CD・デプロイ。

```
.memo/plans/agents/phase5-integration.md を読み、その内容に従って結合テスト、CI/CD、デプロイを実施してください。
Phase 0-4 の成果物は全て利用可能です。
タスク 5.1（結合テスト）、5.2（scheduled handler テスト）を実施してください。
タスク 5.3（GitHub Actions）の CI/CD ファイルを作成してください。
タスク 5.4、5.5（本番デプロイ・実データ検証）はユーザーの承認が必要なため、手順書としてまとめてください。
最後に npx vitest run で全テスト通過を確認してください。
```

---

## 各ステージ間のチェックポイント

各ステージ完了後に以下を実行し、次のステージに進む前に問題がないことを確認:

```bash
# 型チェック
npx tsc --noEmit

# 全テスト実行
npx vitest run

# ファイル構成確認（期待するファイルが存在するか）
ls -la src/**/*.ts
```

**問題があった場合:**
- エラーが発生したファイルを特定し、該当エージェントに修正を依頼
- 複数エージェントの成果物が競合している場合は、手動でマージするか1つのエージェントに統合を依頼

---

## コンフリクト回避ルール

1. **ファイルの所有権**: 各計画書に記載された「成果物」ファイルは、そのエージェントが所有する。他のエージェントが同じファイルを編集する場合は追記のみ。
2. **router.ts の共同編集**: Agent G が骨格を作り、Agent H がルートを追加する。Agent H は既存のコードを変更せず、import と route 追加のみ行う。
3. **events.ts の共同編集**: Agent G が GET ハンドラを書き、Agent H が POST ハンドラを同ファイルに追加する。

---

## 重要な制約（全エージェントに共通）

- e-Gov API v2 の仕様は未確定。仮インターフェースで実装し `// TODO: confirm` で明記する
- `@libsql/client/web` を使う（`@libsql/client` は Workers 非互換）
- Hono のミドルウェア形式で認証・エラーハンドリングを実装
- テストは Vitest + `@cloudflare/vitest-pool-workers`
- 秘密情報（API_KEY, TURSO_AUTH_TOKEN 等）をログに出力しない

# Agent 別実装計画ファイル一覧

各ファイルは独立したエージェントに渡してそのまま作業を開始できる粒度で記述されている。

## ステージ構成と並列実行マップ

```
ステージ1（順次）:
  [Phase 0: Foundation] ─────────────────────────────────────────────

ステージ2（最大4並列）:
  [Agent A: 型定義・スキーマ]   ←── Phase 1 ──→  [Agent B: DB・Repository]
  [Agent C: ミドルウェア]       ←── Phase 2 ──→  [Agent D: ユーティリティ]

ステージ3（2並列）:
  [Agent E: 取得パイプライン]   ←── Phase 3 ──→  [Agent F: 通知パイプライン]

ステージ4（2並列、ルーター定義後）:
  [Agent G: GET系ハンドラ]      ←── Phase 4 ──→  [Agent H: POST系ハンドラ]

ステージ5（順次）:
  [Phase 5: 結合テスト・デプロイ] ──────────────────────────────────
```

## ファイル一覧

| ファイル | フェーズ | エージェント | 内容 |
|---------|---------|------------|------|
| [phase0-foundation.md](./phase0-foundation.md) | Phase 0 | 単独 | プロジェクト初期化（package.json, tsconfig, wrangler.toml, vitest） |
| [phase1-agent-a-types-schema.md](./phase1-agent-a-types-schema.md) | Phase 1 | Agent A | 型定義（Env, API, e-Gov）+ マイグレーションSQL |
| [phase1-agent-b-db-repository.md](./phase1-agent-b-db-repository.md) | Phase 1 | Agent B | DBクライアント + Repository 3つ + テスト |
| [phase2-agent-c-middleware.md](./phase2-agent-c-middleware.md) | Phase 2 | Agent C | 認証 + エラーハンドリングミドルウェア + テスト |
| [phase2-agent-d-utilities.md](./phase2-agent-d-utilities.md) | Phase 2 | Agent D | 日付util + Result型 + Logger + テスト |
| [phase3-agent-e-fetch-pipeline.md](./phase3-agent-e-fetch-pipeline.md) | Phase 3 | Agent E | e-Gov Client + FetchService + テスト |
| [phase3-agent-f-notify-pipeline.md](./phase3-agent-f-notify-pipeline.md) | Phase 3 | Agent F | Notifier IF + SlackNotifier + NotifyService + テスト |
| [phase4-agent-g-get-handlers.md](./phase4-agent-g-get-handlers.md) | Phase 4 | Agent G | Router定義 + GET /health + GET /events + テスト |
| [phase4-agent-h-post-handlers.md](./phase4-agent-h-post-handlers.md) | Phase 4 | Agent H | POST mark-notified + /run/fetch + /run/notify + テスト |
| [phase5-integration.md](./phase5-integration.md) | Phase 5 | 単独 | 結合テスト + CI/CD + デプロイ + 実データ検証 |

## 依存関係グラフ

```
Phase 0 ──→ Phase 1 (Agent A) ──→ Phase 3 (Agent E) ──→ Phase 4 (Agent H) ──→ Phase 5
         ├→ Phase 1 (Agent B) ──→ Phase 3 (Agent E, F) → Phase 4 (Agent G, H) ─┘
         ├→ Phase 2 (Agent C) ──→ Phase 3 (Agent E, F) → Phase 4 (Agent G, H)
         └→ Phase 2 (Agent D) ──→ Phase 3 (Agent E, F)
```

## エージェント間のブロッカー関係

| 後続エージェント | ブロッカー | ブロッカーの成果物 |
|---------------|----------|----------------|
| Agent B | Agent A (1.2) | `src/types/env.ts` |
| Agent E | Agent A, B, C, D | Phase 1-2 全体 |
| Agent F | Agent B, C, D | Phase 1-2 の一部 |
| Agent G | Agent E, F (Phase 3) | サービス層全体 |
| Agent H | Agent G (4.1) + Agent E + Agent F | ルーター定義 + サービス層 |

## 使い方

1. Phase 0 を実行（単独）
2. Agent A, B, C, D を並列起動（ステージ2）
   - Agent B は Agent A の `env.ts` 完了を待機
3. Agent E, F を並列起動（ステージ3）
4. Agent G を起動 → ルーター定義完了後に Agent H を起動（ステージ4）
5. Phase 5 を実行（単独）

# 目的
あなたはシニアSWE兼アーキテクトです。
Cloudflare Workers上にWeb APIを実装し、e-Gov法令API v2由来の「更新法令イベント」を提供するサービスの実装計画を作成してください。

# 前提（固定）
- 実行基盤：Cloudflare Workers
- DB：Turso（libSQL）
- 法令データ：e-Gov 法令API v2（更新法令データの増分取得が前提）
- 要件：監査・再現性は不要。全法令メタデータの常時保持もしない。
- 保存するのは「更新対象になった法令イベント」だけ（通知ログ兼用）
- 実装言語：TypeScript
- DBアクセス：@libsql/client/web（Workers互換）を前提
- 認証：最初は「管理者用APIキー（ヘッダ）」のみでよい（後で拡張可能に）

# 目的のWeb API（MVP）
以下のAPIを提供する想定で、実装計画を立ててください。
- GET /health
- GET /events?from=YYYYMMDD&to=YYYYMMDD&notified=0|1&limit=...&cursor=...
- POST /events/:id/mark-notified  （手動運用用。実際はBatchが更新するがMVPでは用意）
- POST /run/fetch  （手動で増分取得を走らせる。Batchと同じロジックを呼べる設計が望ましい）
- POST /run/notify （手動で通知を走らせる）
※レスポンスはJSON。ページネーションはcursor方式が望ましい。

# DB（MVPのテーブル）
- kv（last_success_date 等）
- fetch_runs（ジョブログ）
- law_update_events（イベント + notified_at + dedupe_key + raw_json）

# 出力してほしい内容
1. ルーティング設計（エンドポイント一覧、リクエスト/レスポンス例、エラー設計）
2. データモデル（スキーマ案、インデックス、UNIQUE制約、マイグレーション方針）
3. 実装アーキテクチャ（ディレクトリ構成、レイヤ分け、共通モジュール設計）
4. Turso接続・クエリ設計（Workers互換の注意点含む）
5. セキュリティ設計（APIキー、レート制限、ログに秘密情報を残さない等）
6. テスト計画（ユニット、結合、ローカル検証、ステージング方針）
7. デプロイ計画（wrangler、環境変数、秘密情報、CI）
8. リスクと対策（e-Gov APIの一時障害、重複、タイムアウト、3ヶ月制限の運用対策など）

# 重要な制約
- e-Gov API v2のエンドポイント名やパラメータ名が不明な場合は、仮のinterfaceとして置き、確認が必要な箇所として明記すること（推測で断言しない）
- ただし「実装計画」として進められる粒度まで具体化すること（タスク分解と完了条件が必要）
- まずMVP、その後の拡張（ウォッチリスト、UI、施行検知、diff等）は「次フェーズ」として分離すること

# 形式
- Markdownで
- 最後に「タスク一覧（優先順位順）」と「Done定義」を書く
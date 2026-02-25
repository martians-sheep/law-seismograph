# 目的
あなたはシニアSWE兼アーキテクトです。
Cloudflare WorkersのCron Triggersで、e-Gov法令API v2から「更新法令（増分）」を定期取得し、Tursoにイベント保存し、通知まで行うBatch（scheduled handler）の実装計画を作成してください。

# 前提（固定）
- 実行基盤：Cloudflare Workers（scheduled handler）
- Cron Triggersを利用（1日1回から開始、後で増やせる）
- DB：Turso（libSQL）
- e-Gov：法令API v2（更新法令データ取得）
- 要件：監査・再現性は不要。全法令メタデータの常時保持もしない。
- 保存するのは「更新対象イベント」だけ
- 実装言語：TypeScript
- DBアクセス：@libsql/client/web（Workers互換）を前提
- 通知：まずSlack webhook（またはメール等、選択肢があるなら抽象化）

# Batchの責務（MVP）
1. kvから last_success_date を取得
2. last_success_date+1 〜 today を日付ループして「更新法令データ」を取得
3. 取得レコードを law_update_events に upsert（dedupe_keyのUNIQUE制約前提）
4. fetch_runs に実行ログを残す
5. 未通知イベント（notified_at is null）をまとめて通知
6. 通知成功したイベントの notified_at を更新
7. 全工程成功なら last_success_date を today に更新

# 追加の運用要件（MVPで入れる）
- リトライ方針（HTTP 5xx / timeout）
- 失敗時のアラート通知（Slack等）
- 「v2の過去3ヶ月制限」で復旧不能になり得る点の運用対策を明文化

# 出力してほしい内容
1. Cron設計（実行頻度、時間、将来増やす場合のWorker分割方針）
2. バッチ処理フロー（ステップ、疑似コード、エラー時の分岐）
3. dedupe_keyの設計と重複排除戦略
4. 取得範囲の計算方法（last_success_dateの更新条件）
5. 通知設計（まとめ方、メッセージフォーマット、失敗時再送）
6. DB負荷と無料枠への配慮（raw_json上限、古いレコード削除、間引き）
7. テスト計画（ローカルでscheduledを再現する方法、疑似日付、モック）
8. デプロイ計画（wrangler、環境変数、シークレット、CI）
9. リスクと対策（ジョブ落ち、重複通知、部分成功、外部API障害等）

# 重要な制約
- e-Gov API v2の詳細が不明な部分は「確認事項」として明記し、計画は止めない（仮のインターフェースで進める）
- 監査をしない前提でも、最低限「二重通知しない」「再実行に強い」ことは必須
- 将来Web APIから手動実行できるように、fetch/notifyロジックは共通化する設計にすること

# 形式
- Markdownで
- 最後に「タスク一覧（優先順位順）」と「Done定義」を書く
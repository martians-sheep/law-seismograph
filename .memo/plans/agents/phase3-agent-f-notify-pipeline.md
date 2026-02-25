# Phase 3 - Agent F: 通知パイプライン

## 担当: Agent F（Agent E と並列実行）

## 目標
未通知イベントを Slack に通知し、notified_at を更新する一連のフローが動作する状態。

## 前提
- Phase 0, 1, 2 が完了済み
- 以下のモジュールが利用可能:
  - `src/repositories/event-repository.ts` (Agent B)
  - `src/db/schema.ts` (Agent B)
  - `src/lib/logger.ts` (Agent D)
  - `src/middleware/error-handler.ts` (Agent C — AppError)

## タスク一覧

### 3.4 Notifier インターフェース

**ファイル:** `src/notifications/notifier.ts`

```typescript
import type { EventRow } from "../db/schema";

export interface NotificationMessage {
  events: EventRow[];
  summary: string;
}

export interface Notifier {
  /** イベント通知を送信 */
  send(message: NotificationMessage): Promise<void>;

  /** アラート（エラー通知等）を送信 */
  sendAlert(message: string): Promise<void>;
}
```

**Done定義:** インターフェースが定義され、コンパイルが通る

---

### 3.3 SlackNotifier

**ファイル:** `src/notifications/slack-notifier.ts`
**テスト:** `test/notifications/slack-notifier.test.ts`

**仕様:**
- `Notifier` インターフェースを実装
- Slack Incoming Webhook URL に POST
- メッセージフォーマット: Block Kit または mrkdwn テキスト

```typescript
import type { Notifier, NotificationMessage } from "./notifier";
import type { EventRow } from "../db/schema";

export class SlackNotifier implements Notifier {
  constructor(private webhookUrl: string) {}

  async send(message: NotificationMessage): Promise<void> {
    const text = this.formatEvents(message);
    await this.postToSlack(text);
  }

  async sendAlert(message: string): Promise<void> {
    const text = `⚠️ *Alert*: ${message}`;
    await this.postToSlack(text);
  }

  private formatEvents(message: NotificationMessage): string {
    const header = `📋 *法令更新通知（${message.events.length}件）*`;
    const divider = "────────────────────";
    const items = message.events
      .map((e) => `• [${e.event_type ?? "不明"}] ${e.law_title}（${this.formatDate(e.event_date)}）`)
      .join("\n");

    return `${header}\n${divider}\n${items}\n${divider}`;
  }

  private formatDate(yyyymmdd: string): string {
    return `${yyyymmdd.slice(0, 4)}/${yyyymmdd.slice(4, 6)}/${yyyymmdd.slice(6, 8)}`;
  }

  private async postToSlack(text: string): Promise<void> {
    const response = await fetch(this.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });

    if (!response.ok) {
      throw new Error(`Slack webhook failed: ${response.status} ${response.statusText}`);
    }
  }
}
```

**テストケース（モック fetch 使用）:**
- 正常: イベント3件 → 正しいフォーマットで POST
- 正常: sendAlert → `⚠️ Alert:` 形式で POST
- 空配列: イベント0件 → 送信されるが「0件」表示
- Webhook エラー: 500 → Error throw
- メッセージフォーマット: event_type が null → "不明" 表示
- メッセージフォーマット: 日付が YYYYMMDD → YYYY/MM/DD 変換

**Done定義:** 全テストケースが通る

---

### 3.5 NotifyService

**ファイル:** `src/services/notify-service.ts`
**テスト:** `test/services/notify-service.test.ts`

**仕様:**
- 未通知イベント（`notified_at IS NULL`）を取得
- イベントをまとめて1メッセージで通知
- 通知成功 → `notified_at` を一括更新（`client.batch()` 使用）
- 通知失敗 → `notified_at` を更新しない（次回再送）
- **二重通知防止**: `markNotifiedBatch` は `AND notified_at IS NULL` 条件付き

```typescript
import type { Notifier } from "../notifications/notifier";
import type { EventRepository } from "../repositories/event-repository";

export interface NotifyResult {
  notifiedCount: number;
}

export class NotifyService {
  /** 1回の通知で送信する最大件数 */
  private static readonly MAX_BATCH = 100;

  constructor(
    private eventRepo: EventRepository,
    private notifier: Notifier
  ) {}

  async execute(): Promise<NotifyResult> {
    // 1. 未通知イベントを取得
    const events = await this.eventRepo.findUnnotified(
      NotifyService.MAX_BATCH
    );

    if (events.length === 0) {
      return { notifiedCount: 0 };
    }

    // 2. まとめて通知
    const message = {
      events,
      summary: `${events.length}件の法令更新`,
    };
    await this.notifier.send(message);

    // 3. 通知成功 → notified_at を一括更新
    const ids = events.map((e) => e.id);
    await this.eventRepo.markNotifiedBatch(ids);

    return { notifiedCount: events.length };
  }
}
```

**処理フローの詳細:**

```
1. findUnnotified(100)
   → SELECT * FROM law_update_events
     WHERE notified_at IS NULL
     ORDER BY event_date ASC, id ASC
     LIMIT 100

2. notifier.send({ events, summary })
   → Slack Webhook POST

3. markNotifiedBatch([1, 2, 3])
   → client.batch([
       "UPDATE law_update_events SET notified_at = ? WHERE id = 1 AND notified_at IS NULL",
       "UPDATE law_update_events SET notified_at = ? WHERE id = 2 AND notified_at IS NULL",
       "UPDATE law_update_events SET notified_at = ? WHERE id = 3 AND notified_at IS NULL",
     ])
```

**二重通知防止の仕組み:**
- `AND notified_at IS NULL` の条件付き UPDATE
- 並行実行された場合、片方の UPDATE は affected rows = 0 になる
- 通知自体は重複する可能性があるが、notified_at は1回だけ設定される

**テストケース（モック Repository + モック Notifier）:**
- 正常: 未通知3件 → 通知 → markNotifiedBatch(3件)
- 未通知なし: 0件 → 通知呼ばれない → notifiedCount = 0
- 通知失敗: notifier.send() が throw → markNotifiedBatch は呼ばれない
- 最大件数: 100件超のイベント → 100件だけ取得・通知
- notifier.send に渡されるメッセージ形式が正しい

**Done定義:** 全テストケースが通る

---

## 成果物

```
src/
├── notifications/
│   ├── notifier.ts
│   └── slack-notifier.ts
└── services/
    └── notify-service.ts
test/
├── notifications/
│   └── slack-notifier.test.ts
└── services/
    └── notify-service.test.ts
```

## 他エージェントとの依存関係

| 依存する成果物 | 提供元 |
|-------------|-------|
| `src/repositories/event-repository.ts` | Agent B (1.6) |
| `src/db/schema.ts` (EventRow) | Agent B |
| `src/lib/logger.ts` | Agent D (2.5) |

| 提供する成果物 | 依存するエージェント |
|-------------|-----------------|
| `notifier.ts` (インターフェース) | Phase 4 scheduled handler |
| `slack-notifier.ts` | Phase 4 scheduled handler, Agent H (4.6 POST /run/notify) |
| `notify-service.ts` | Agent H (4.6 POST /run/notify), Phase 4 scheduled handler |

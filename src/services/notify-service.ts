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
    private notifier: Notifier,
  ) {}

  async execute(): Promise<NotifyResult> {
    // 1. 未通知イベントを取得
    const events = await this.eventRepo.findUnnotified(
      NotifyService.MAX_BATCH,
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

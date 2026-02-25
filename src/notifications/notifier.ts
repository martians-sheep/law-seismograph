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

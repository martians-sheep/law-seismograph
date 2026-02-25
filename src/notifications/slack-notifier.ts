import type { Notifier, NotificationMessage } from "./notifier";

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

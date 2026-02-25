import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SlackNotifier } from "../../src/notifications/slack-notifier";
import type { EventRow } from "../../src/db/schema";

function makeEvent(overrides: Partial<EventRow> = {}): EventRow {
  return {
    id: 1,
    dedupe_key: "test-key",
    law_id: "law-001",
    law_title: "テスト法律",
    event_date: "20240315",
    event_type: "amendment",
    notified_at: null,
    raw_json: null,
    fetch_run_id: 1,
    created_at: "2024-01-01 00:00:00",
    ...overrides,
  };
}

describe("SlackNotifier", () => {
  const webhookUrl = "https://hooks.slack.com/services/TEST/WEBHOOK";
  let notifier: SlackNotifier;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    notifier = new SlackNotifier(webhookUrl);
    fetchSpy = vi.fn().mockResolvedValue(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("send", () => {
    it("イベント3件を正しいフォーマットで POST する", async () => {
      const events = [
        makeEvent({ id: 1, law_title: "法律A", event_date: "20240101", event_type: "enactment" }),
        makeEvent({ id: 2, law_title: "法律B", event_date: "20240215", event_type: "amendment" }),
        makeEvent({ id: 3, law_title: "法律C", event_date: "20240320", event_type: "repeal" }),
      ];

      await notifier.send({ events, summary: "3件の法令更新" });

      expect(fetchSpy).toHaveBeenCalledOnce();
      const [url, options] = fetchSpy.mock.calls[0];
      expect(url).toBe(webhookUrl);
      expect(options.method).toBe("POST");
      expect(options.headers["Content-Type"]).toBe("application/json");

      const body = JSON.parse(options.body);
      expect(body.text).toContain("法令更新通知（3件）");
      expect(body.text).toContain("[enactment] 法律A（2024/01/01）");
      expect(body.text).toContain("[amendment] 法律B（2024/02/15）");
      expect(body.text).toContain("[repeal] 法律C（2024/03/20）");
    });

    it("イベント0件でも送信される（0件表示）", async () => {
      await notifier.send({ events: [], summary: "0件" });

      expect(fetchSpy).toHaveBeenCalledOnce();
      const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
      expect(body.text).toContain("法令更新通知（0件）");
    });

    it("event_type が null のとき「不明」と表示される", async () => {
      const events = [makeEvent({ event_type: null, law_title: "不明法律" })];

      await notifier.send({ events, summary: "1件" });

      const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
      expect(body.text).toContain("[不明] 不明法律");
    });

    it("日付が YYYYMMDD から YYYY/MM/DD に変換される", async () => {
      const events = [makeEvent({ event_date: "20261231" })];

      await notifier.send({ events, summary: "1件" });

      const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
      expect(body.text).toContain("2026/12/31");
    });

    it("Webhook エラー時に Error を throw する", async () => {
      fetchSpy.mockResolvedValue(
        new Response("Internal Server Error", { status: 500, statusText: "Internal Server Error" }),
      );

      await expect(
        notifier.send({ events: [makeEvent()], summary: "1件" }),
      ).rejects.toThrow("Slack webhook failed: 500 Internal Server Error");
    });
  });

  describe("sendAlert", () => {
    it("Alert 形式で POST する", async () => {
      await notifier.sendAlert("データベース接続エラー");

      expect(fetchSpy).toHaveBeenCalledOnce();
      const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
      expect(body.text).toBe("⚠️ *Alert*: データベース接続エラー");
    });

    it("Webhook エラー時に Error を throw する", async () => {
      fetchSpy.mockResolvedValue(
        new Response("Bad Gateway", { status: 502, statusText: "Bad Gateway" }),
      );

      await expect(
        notifier.sendAlert("test alert"),
      ).rejects.toThrow("Slack webhook failed: 502 Bad Gateway");
    });
  });
});

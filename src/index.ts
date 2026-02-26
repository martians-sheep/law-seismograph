import app from "./router";
import type { Env } from "./types/env";
import { createDb } from "./db/client";
import { FetchService } from "./services/fetch-service";
import { NotifyService } from "./services/notify-service";
import { EgovApiClient } from "./services/egov-client";
import { EventRepository } from "./repositories/event-repository";
import { KvRepository } from "./repositories/kv-repository";
import { FetchRunRepository } from "./repositories/fetch-run-repository";
import { SlackNotifier } from "./notifications/slack-notifier";
import { createLogger } from "./lib/logger";

export type { Env };

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const logger = createLogger({ handler: "scheduled", cron: controller.cron });
    logger.info("Scheduled handler started");

    const db = createDb(env);
    const egovClient = new EgovApiClient();
    const eventRepo = new EventRepository(db);
    const kvRepo = new KvRepository(db);
    const fetchRunRepo = new FetchRunRepository(db);
    const notifier = new SlackNotifier(env.SLACK_WEBHOOK_URL);

    const fetchService = new FetchService(egovClient, eventRepo, kvRepo, fetchRunRepo);
    const notifyService = new NotifyService(eventRepo, notifier);

    try {
      // 1. e-Gov API から増分取得
      const fetchResult = await fetchService.executeAuto();
      logger.info("Fetch completed", {
        runId: fetchResult.runId,
        eventsCount: fetchResult.eventsCount,
        dateFrom: fetchResult.dateFrom,
        dateTo: fetchResult.dateTo,
        hasErrors: fetchResult.hasErrors,
      });

      // 2. 未通知イベントを Slack に送信
      const notifyResult = await notifyService.execute();
      logger.info("Notify completed", {
        notifiedCount: notifyResult.notifiedCount,
      });

      // 3. エラーがあった場合はアラート送信
      if (fetchResult.hasErrors) {
        await notifier.sendAlert(
          `Fetch partially failed: ${fetchResult.errorSummary ?? "unknown error"}`,
        );
      }
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : String(e);
      logger.error("Scheduled handler failed", { error: errorMsg });

      try {
        await notifier.sendAlert(`Scheduled handler failed: ${errorMsg}`);
      } catch {
        logger.error("Failed to send alert notification");
      }
    }
  },
};

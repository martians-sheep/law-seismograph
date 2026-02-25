import { Hono } from "hono";
import type { Env } from "../types/env";
import { FetchService } from "../services/fetch-service";
import { EgovApiClient } from "../services/egov-client";
import { EventRepository } from "../repositories/event-repository";
import { KvRepository } from "../repositories/kv-repository";
import { FetchRunRepository } from "../repositories/fetch-run-repository";
import { NotifyService } from "../services/notify-service";
import { SlackNotifier } from "../notifications/slack-notifier";
import { createDb } from "../db/client";
import { isValidYYYYMMDD } from "../lib/date";
import { validationError } from "../middleware/error-handler";

type HonoEnv = { Bindings: Env };

export const runRoutes = new Hono<HonoEnv>();

runRoutes.post("/run/fetch", async (c) => {
  const body = await c.req.json().catch(() => ({}));

  const from = body?.from as string | undefined;
  const to = body?.to as string | undefined;

  if (from && !isValidYYYYMMDD(from)) {
    throw validationError("Parameter 'from' must be YYYYMMDD format");
  }
  if (to && !isValidYYYYMMDD(to)) {
    throw validationError("Parameter 'to' must be YYYYMMDD format");
  }
  if ((from && !to) || (!from && to)) {
    throw validationError("Both 'from' and 'to' must be provided together");
  }

  const db = createDb(c.env);
  const egovClient = new EgovApiClient();
  const eventRepo = new EventRepository(db);
  const kvRepo = new KvRepository(db);
  const fetchRunRepo = new FetchRunRepository(db);
  const fetchService = new FetchService(egovClient, eventRepo, kvRepo, fetchRunRepo);

  const result = from && to
    ? await fetchService.execute(from, to)
    : await fetchService.executeAuto();

  return c.json({
    ok: true as const,
    run_id: result.runId,
    events_count: result.eventsCount,
    date_from: result.dateFrom,
    date_to: result.dateTo,
    ...(result.hasErrors && { has_errors: true, error_summary: result.errorSummary }),
  });
});

runRoutes.post("/run/notify", async (c) => {
  const db = createDb(c.env);
  const eventRepo = new EventRepository(db);
  const notifier = new SlackNotifier(c.env.SLACK_WEBHOOK_URL);
  const notifyService = new NotifyService(eventRepo, notifier);

  const result = await notifyService.execute();

  return c.json({
    ok: true as const,
    notified_count: result.notifiedCount,
  });
});

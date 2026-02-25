import { Hono } from "hono";
import type { Context } from "hono";
import type { Env } from "../types/env";
import { createDb } from "../db/client";
import { EventRepository } from "../repositories/event-repository";
import { isValidYYYYMMDD } from "../lib/date";
import { validationError } from "../middleware/error-handler";

type HonoEnv = { Bindings: Env };

interface ValidatedEventsQuery {
  from?: string;
  to?: string;
  notified?: "0" | "1";
  limit: number;
  cursor?: string;
}

function validateEventsQuery(c: Context<HonoEnv>): ValidatedEventsQuery {
  const from = c.req.query("from");
  const to = c.req.query("to");
  const notified = c.req.query("notified");
  const limitStr = c.req.query("limit");
  const cursor = c.req.query("cursor");

  if (from && !isValidYYYYMMDD(from)) {
    throw validationError("Parameter 'from' must be YYYYMMDD format");
  }
  if (to && !isValidYYYYMMDD(to)) {
    throw validationError("Parameter 'to' must be YYYYMMDD format");
  }
  if (notified && notified !== "0" && notified !== "1") {
    throw validationError("Parameter 'notified' must be 0 or 1");
  }

  const limit = limitStr ? parseInt(limitStr, 10) : 20;
  if (isNaN(limit) || limit < 1 || limit > 100) {
    throw validationError("Parameter 'limit' must be between 1 and 100");
  }

  return {
    from,
    to,
    notified: notified as "0" | "1" | undefined,
    limit,
    cursor,
  };
}

/** cursor → { eventDate, id } */
function decodeCursor(
  cursor: string,
): { eventDate: string; id: number } | null {
  try {
    const decoded = atob(cursor);
    const [eventDate, idStr] = decoded.split(":");
    const id = parseInt(idStr, 10);
    if (!isValidYYYYMMDD(eventDate) || isNaN(id)) return null;
    return { eventDate, id };
  } catch {
    return null;
  }
}

/** { eventDate, id } → cursor */
function encodeCursor(eventDate: string, id: number): string {
  return btoa(`${eventDate}:${id}`);
}

export const eventsRoutes = new Hono<HonoEnv>();

eventsRoutes.get("/events", async (c) => {
  const query = validateEventsQuery(c);
  const db = createDb(c.env);
  const eventRepo = new EventRepository(db);

  // カーソルデコード
  let cursorData: { eventDate: string; id: number } | undefined;
  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    if (!decoded) {
      throw validationError("Invalid cursor format");
    }
    cursorData = decoded;
  }

  // Repository に委譲
  const result = await eventRepo.findMany({
    from: query.from,
    to: query.to,
    notified: query.notified,
    limit: query.limit,
    cursor: cursorData,
  });

  // next_cursor 生成
  let nextCursor: string | null = null;
  if (result.hasMore && result.events.length > 0) {
    const last = result.events[result.events.length - 1];
    nextCursor = encodeCursor(last.event_date, last.id);
  }

  // raw_json は一覧では返さない（データ量削減）
  const events = result.events.map(({ raw_json, ...rest }) => rest);

  return c.json({
    events,
    next_cursor: nextCursor,
    has_more: result.hasMore,
  });
});

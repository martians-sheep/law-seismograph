import { Hono } from "hono";
import type { Env } from "../types/env";
import { EventRepository } from "../repositories/event-repository";
import { createDb } from "../db/client";
import { validationError, notFound } from "../middleware/error-handler";

type HonoEnv = { Bindings: Env };

export const markNotifiedRoutes = new Hono<HonoEnv>();

markNotifiedRoutes.post("/events/:id/mark-notified", async (c) => {
  const idStr = c.req.param("id");
  const id = parseInt(idStr, 10);

  if (isNaN(id) || id <= 0) {
    throw validationError("Parameter 'id' must be a positive integer");
  }

  const db = createDb(c.env);
  const eventRepo = new EventRepository(db);

  const event = await eventRepo.findById(id);
  if (!event) {
    throw notFound(`Event not found: ${id}`);
  }

  const success = await eventRepo.markNotified(id);
  if (!success) {
    // Already notified (idempotent) - still return success
  }

  return c.json({
    ok: true as const,
    id,
    notified_at: new Date().toISOString(),
  });
});

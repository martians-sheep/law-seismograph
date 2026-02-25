import { Hono } from "hono";
import type { Env } from "../types/env";

type HonoEnv = { Bindings: Env };

export const healthRoutes = new Hono<HonoEnv>();

healthRoutes.get("/health", (c) => {
  return c.json({
    status: "ok" as const,
    timestamp: new Date().toISOString(),
  });
});

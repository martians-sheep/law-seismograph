import { Hono } from "hono";
import type { Env } from "./types/env";
import { authMiddleware } from "./middleware/auth";
import { errorHandler } from "./middleware/error-handler";
import { healthRoutes } from "./handlers/health";
import { eventsRoutes } from "./handlers/events";
import { runRoutes } from "./handlers/run";
import { markNotifiedRoutes } from "./handlers/mark-notified";

type HonoEnv = { Bindings: Env };

const app = new Hono<HonoEnv>();

// グローバルミドルウェア
app.onError(errorHandler);
app.use("*", authMiddleware);

// --- Routes ---
// GET /health (Agent G)
app.route("/", healthRoutes);
// GET /events (Agent G)
// POST /events/:id/mark-notified (Agent H)
app.route("/", eventsRoutes);
app.route("/", markNotifiedRoutes);
// POST /run/fetch, POST /run/notify (Agent H)
app.route("/", runRoutes);

export default app;

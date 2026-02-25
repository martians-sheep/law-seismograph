import app from "./router";
import type { Env } from "./types/env";

export type { Env };

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // Phase 4 batch / 別タスクで実装
  },
};

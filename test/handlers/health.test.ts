import { describe, it, expect } from "vitest";
import { Hono } from "hono";
import { authMiddleware } from "../../src/middleware/auth";
import { errorHandler } from "../../src/middleware/error-handler";
import { healthRoutes } from "../../src/handlers/health";

type TestEnv = { Bindings: { API_KEY: string } };

function createApp() {
  const app = new Hono<TestEnv>();
  app.onError(errorHandler);
  app.use("*", authMiddleware);
  app.route("/", healthRoutes);
  return app;
}

describe("GET /health", () => {
  const app = createApp();
  const env = { API_KEY: "test-secret-key" };

  it("200 が返る", async () => {
    const res = await app.request("/health", {}, env);
    expect(res.status).toBe(200);
  });

  it("status が 'ok'", async () => {
    const res = await app.request("/health", {}, env);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe("ok");
  });

  it("timestamp が ISO8601 形式", async () => {
    const res = await app.request("/health", {}, env);
    const body = (await res.json()) as { timestamp: string };
    expect(body.timestamp).toBeDefined();
    expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
  });

  it("認証ヘッダーなしでもアクセス可能", async () => {
    const res = await app.request("/health", {}, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe("ok");
  });
});

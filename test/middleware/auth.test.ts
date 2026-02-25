import { describe, it, expect } from "vitest";
import { Hono } from "hono";
import { authMiddleware } from "../../src/middleware/auth";

type TestEnv = { Bindings: { API_KEY: string } };

function createApp() {
  const app = new Hono<TestEnv>();
  app.use("*", authMiddleware);
  app.get("/health", (c) => c.text("ok"));
  app.get("/protected", (c) => c.text("protected"));
  return app;
}

describe("authMiddleware", () => {
  const app = createApp();
  const env = { API_KEY: "test-secret-key" };

  it("/health は認証なしで通過する", async () => {
    const res = await app.request("/health", {}, env);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
  });

  it("有効な API キーで next() が呼ばれる", async () => {
    const res = await app.request(
      "/protected",
      { headers: { "X-API-Key": "test-secret-key" } },
      env
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("protected");
  });

  it("API キーなしで 401 UNAUTHORIZED", async () => {
    const res = await app.request("/protected", {}, env);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body).toEqual({
      error: { code: "UNAUTHORIZED", message: "Invalid API key" },
    });
  });

  it("不正な API キーで 401 UNAUTHORIZED", async () => {
    const res = await app.request(
      "/protected",
      { headers: { "X-API-Key": "wrong-key" } },
      env
    );
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body).toEqual({
      error: { code: "UNAUTHORIZED", message: "Invalid API key" },
    });
  });

  it("空文字の API キーで 401 UNAUTHORIZED", async () => {
    const res = await app.request(
      "/protected",
      { headers: { "X-API-Key": "" } },
      env
    );
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body).toEqual({
      error: { code: "UNAUTHORIZED", message: "Invalid API key" },
    });
  });
});

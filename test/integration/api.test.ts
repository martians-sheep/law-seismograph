import { SELF } from "cloudflare:test";
import { env as rawEnv } from "cloudflare:test";
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Env } from "../../src/types/env";

const env = rawEnv as Env;

/**
 * Web API Integration Tests
 *
 * SELF.fetch を使い、実際の Worker エントリポイント経由で
 * ミドルウェア → ルーティング → ハンドラ の一連フローを検証する。
 *
 * DB 接続が必要なテストは別ファイルのユニットテストでカバー済みのため、
 * ここでは Worker レベルのルーティング・認証・バリデーションを確認する。
 */

describe("Web API Integration", () => {
  // --- GET /health ---
  describe("GET /health", () => {
    it("returns 200 without auth", async () => {
      const response = await SELF.fetch("http://localhost/health");
      expect(response.status).toBe(200);
      const body = (await response.json()) as { status: string; timestamp: string };
      expect(body.status).toBe("ok");
      expect(body.timestamp).toBeDefined();
    });

    it("returns JSON content-type", async () => {
      const response = await SELF.fetch("http://localhost/health");
      expect(response.headers.get("content-type")).toContain("application/json");
    });
  });

  // --- Auth middleware ---
  describe("Auth middleware", () => {
    it("GET /events without API key returns 401", async () => {
      const response = await SELF.fetch("http://localhost/events");
      expect(response.status).toBe(401);
      const body = (await response.json()) as { error: { code: string } };
      expect(body.error.code).toBe("UNAUTHORIZED");
    });

    it("POST /run/fetch without API key returns 401", async () => {
      const response = await SELF.fetch("http://localhost/run/fetch", {
        method: "POST",
      });
      expect(response.status).toBe(401);
    });

    it("POST /run/notify without API key returns 401", async () => {
      const response = await SELF.fetch("http://localhost/run/notify", {
        method: "POST",
      });
      expect(response.status).toBe(401);
    });

    it("POST /events/1/mark-notified without API key returns 401", async () => {
      const response = await SELF.fetch("http://localhost/events/1/mark-notified", {
        method: "POST",
      });
      expect(response.status).toBe(401);
    });

    it("wrong API key returns 401", async () => {
      const response = await SELF.fetch("http://localhost/events", {
        headers: { "X-API-Key": "wrong-key" },
      });
      expect(response.status).toBe(401);
    });
  });

  // --- Validation (GET /events) ---
  describe("GET /events validation", () => {
    it("invalid 'from' returns 400 VALIDATION_ERROR", async () => {
      const response = await SELF.fetch("http://localhost/events?from=invalid", {
        headers: { "X-API-Key": env.API_KEY },
      });
      expect(response.status).toBe(400);
      const body = (await response.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(body.error.message).toContain("from");
    });

    it("invalid 'to' returns 400 VALIDATION_ERROR", async () => {
      const response = await SELF.fetch("http://localhost/events?to=bad", {
        headers: { "X-API-Key": env.API_KEY },
      });
      expect(response.status).toBe(400);
      const body = (await response.json()) as { error: { code: string } };
      expect(body.error.code).toBe("VALIDATION_ERROR");
    });

    it("invalid 'notified' returns 400 VALIDATION_ERROR", async () => {
      const response = await SELF.fetch("http://localhost/events?notified=2", {
        headers: { "X-API-Key": env.API_KEY },
      });
      expect(response.status).toBe(400);
      const body = (await response.json()) as { error: { code: string } };
      expect(body.error.code).toBe("VALIDATION_ERROR");
    });

    it("limit=0 returns 400 VALIDATION_ERROR", async () => {
      const response = await SELF.fetch("http://localhost/events?limit=0", {
        headers: { "X-API-Key": env.API_KEY },
      });
      expect(response.status).toBe(400);
    });

    it("limit=999 returns 400 VALIDATION_ERROR", async () => {
      const response = await SELF.fetch("http://localhost/events?limit=999", {
        headers: { "X-API-Key": env.API_KEY },
      });
      expect(response.status).toBe(400);
    });

    it("invalid cursor returns 400 VALIDATION_ERROR", async () => {
      const response = await SELF.fetch("http://localhost/events?cursor=!!!bad!!!", {
        headers: { "X-API-Key": env.API_KEY },
      });
      expect(response.status).toBe(400);
    });
  });

  // --- Validation (POST /run/fetch) ---
  describe("POST /run/fetch validation", () => {
    it("invalid 'from' format returns 400", async () => {
      const response = await SELF.fetch("http://localhost/run/fetch", {
        method: "POST",
        headers: {
          "X-API-Key": env.API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: "2024-01-01", to: "20240103" }),
      });
      expect(response.status).toBe(400);
      const body = (await response.json()) as { error: { code: string } };
      expect(body.error.code).toBe("VALIDATION_ERROR");
    });

    it("'from' without 'to' returns 400", async () => {
      const response = await SELF.fetch("http://localhost/run/fetch", {
        method: "POST",
        headers: {
          "X-API-Key": env.API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: "20240101" }),
      });
      expect(response.status).toBe(400);
      const body = (await response.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(body.error.message).toContain("Both");
    });
  });

  // --- Validation (POST /events/:id/mark-notified) ---
  describe("POST /events/:id/mark-notified validation", () => {
    it("non-numeric id returns 400", async () => {
      const response = await SELF.fetch("http://localhost/events/abc/mark-notified", {
        method: "POST",
        headers: { "X-API-Key": env.API_KEY },
      });
      expect(response.status).toBe(400);
      const body = (await response.json()) as { error: { code: string } };
      expect(body.error.code).toBe("VALIDATION_ERROR");
    });

    it("negative id returns 400", async () => {
      const response = await SELF.fetch("http://localhost/events/-1/mark-notified", {
        method: "POST",
        headers: { "X-API-Key": env.API_KEY },
      });
      expect(response.status).toBe(400);
    });
  });

  // --- 404 route ---
  describe("Unknown routes", () => {
    it("GET /unknown without auth returns 401", async () => {
      const response = await SELF.fetch("http://localhost/unknown");
      expect(response.status).toBe(401);
    });

    it("GET /unknown with auth returns 404", async () => {
      const response = await SELF.fetch("http://localhost/unknown", {
        headers: { "X-API-Key": env.API_KEY },
      });
      expect(response.status).toBe(404);
    });
  });
});

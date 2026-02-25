import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createLogger } from "../../src/lib/logger";

describe("createLogger", () => {
  let consoleSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleSpy.mockRestore();
  });

  function getLogEntry(): Record<string, unknown> {
    const call = consoleSpy.mock.calls[0][0] as string;
    return JSON.parse(call);
  }

  describe("ログレベル", () => {
    it("info が正しいレベルで出力される", () => {
      const logger = createLogger();
      logger.info("test message");
      const entry = getLogEntry();
      expect(entry.level).toBe("info");
      expect(entry.message).toBe("test message");
      expect(entry.timestamp).toBeDefined();
    });

    it("warn が正しいレベルで出力される", () => {
      const logger = createLogger();
      logger.warn("warning message");
      const entry = getLogEntry();
      expect(entry.level).toBe("warn");
      expect(entry.message).toBe("warning message");
    });

    it("error が正しいレベルで出力される", () => {
      const logger = createLogger();
      logger.error("error message");
      const entry = getLogEntry();
      expect(entry.level).toBe("error");
      expect(entry.message).toBe("error message");
    });
  });

  describe("data の出力", () => {
    it("data がログに含まれる", () => {
      const logger = createLogger();
      logger.info("fetch done", { events_count: 3, date_from: "20260220" });
      const entry = getLogEntry();
      expect(entry.data).toEqual({
        events_count: 3,
        date_from: "20260220",
      });
    });

    it("data なしの場合は data キーが含まれない", () => {
      const logger = createLogger();
      logger.info("simple message");
      const entry = getLogEntry();
      expect(entry.data).toBeUndefined();
    });
  });

  describe("context の出力", () => {
    it("context が出力に含まれる", () => {
      const logger = createLogger({ request_id: "abc123" });
      logger.info("test");
      const entry = getLogEntry();
      expect(entry.context).toEqual({ request_id: "abc123" });
    });

    it("context なしの場合は context キーが含まれない", () => {
      const logger = createLogger();
      logger.info("test");
      const entry = getLogEntry();
      expect(entry.context).toBeUndefined();
    });
  });

  describe("秘密情報マスキング", () => {
    it("api_key がマスキングされる", () => {
      const logger = createLogger();
      logger.info("request", { api_key: "secret123", url: "/api/data" });
      const entry = getLogEntry();
      const data = entry.data as Record<string, unknown>;
      expect(data.api_key).toBe("***");
      expect(data.url).toBe("/api/data");
    });

    it("authorization がマスキングされる", () => {
      const logger = createLogger();
      logger.info("request", { authorization: "Bearer token123" });
      const entry = getLogEntry();
      const data = entry.data as Record<string, unknown>;
      expect(data.authorization).toBe("***");
    });

    it("password がマスキングされる", () => {
      const logger = createLogger();
      logger.info("login", { password: "mypassword", user: "admin" });
      const entry = getLogEntry();
      const data = entry.data as Record<string, unknown>;
      expect(data.password).toBe("***");
      expect(data.user).toBe("admin");
    });

    it("token がマスキングされる", () => {
      const logger = createLogger();
      logger.info("auth", { token: "abc123" });
      const entry = getLogEntry();
      const data = entry.data as Record<string, unknown>;
      expect(data.token).toBe("***");
    });

    it("turso_auth_token がマスキングされる", () => {
      const logger = createLogger();
      logger.info("db", { turso_auth_token: "secret" });
      const entry = getLogEntry();
      const data = entry.data as Record<string, unknown>;
      expect(data.turso_auth_token).toBe("***");
    });

    it("slack_webhook_url がマスキングされる", () => {
      const logger = createLogger();
      logger.info("notify", { slack_webhook_url: "https://hooks.slack.com/xxx" });
      const entry = getLogEntry();
      const data = entry.data as Record<string, unknown>;
      expect(data.slack_webhook_url).toBe("***");
    });

    it("大文字小文字不問でマスキングされる", () => {
      const logger = createLogger();
      logger.info("request", { API_KEY: "secret", Authorization: "bearer" });
      const entry = getLogEntry();
      const data = entry.data as Record<string, unknown>;
      expect(data.API_KEY).toBe("***");
      expect(data.Authorization).toBe("***");
    });

    it("ネストされたオブジェクト内の秘密情報もマスキングされる", () => {
      const logger = createLogger();
      logger.info("request", {
        headers: {
          authorization: "Bearer token123",
          "content-type": "application/json",
        },
        config: {
          api_key: "secret",
          timeout: 5000,
        },
      });
      const entry = getLogEntry();
      const data = entry.data as Record<string, unknown>;
      const headers = data.headers as Record<string, unknown>;
      const config = data.config as Record<string, unknown>;
      expect(headers.authorization).toBe("***");
      expect(headers["content-type"]).toBe("application/json");
      expect(config.api_key).toBe("***");
      expect(config.timeout).toBe(5000);
    });

    it("SENSITIVE_KEYS 以外のキーはマスキングされない", () => {
      const logger = createLogger();
      logger.info("data", {
        name: "test",
        count: 42,
        enabled: true,
      });
      const entry = getLogEntry();
      const data = entry.data as Record<string, unknown>;
      expect(data.name).toBe("test");
      expect(data.count).toBe(42);
      expect(data.enabled).toBe(true);
    });
  });

  describe("timestamp", () => {
    it("ISO 8601 形式のタイムスタンプが含まれる", () => {
      const logger = createLogger();
      logger.info("test");
      const entry = getLogEntry();
      expect(typeof entry.timestamp).toBe("string");
      // ISO 8601 format check
      expect(new Date(entry.timestamp as string).toISOString()).toBe(
        entry.timestamp,
      );
    });
  });
});

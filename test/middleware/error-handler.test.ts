import { describe, it, expect } from "vitest";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import {
  AppError,
  errorHandler,
  notFound,
  validationError,
  egovApiError,
} from "../../src/middleware/error-handler";

function createApp(errorToThrow: Error) {
  const app = new Hono();
  app.onError(errorHandler);
  app.get("/test", () => {
    throw errorToThrow;
  });
  return app;
}

describe("errorHandler", () => {
  it("AppError NOT_FOUND → 404 JSON", async () => {
    const app = createApp(notFound("Resource not found"));
    const res = await app.request("/test");
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body).toEqual({
      error: { code: "NOT_FOUND", message: "Resource not found" },
    });
  });

  it("AppError VALIDATION_ERROR → 400 JSON", async () => {
    const app = createApp(validationError("Invalid input"));
    const res = await app.request("/test");
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toEqual({
      error: { code: "VALIDATION_ERROR", message: "Invalid input" },
    });
  });

  it("AppError EGOV_API_ERROR → 502 JSON", async () => {
    const app = createApp(egovApiError("e-Gov API unavailable"));
    const res = await app.request("/test");
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body).toEqual({
      error: { code: "EGOV_API_ERROR", message: "e-Gov API unavailable" },
    });
  });

  it("HTTPException → 対応するステータスの JSON", async () => {
    const app = createApp(new HTTPException(403, { message: "Forbidden" }));
    const res = await app.request("/test");
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body).toEqual({
      error: { code: "HTTP_ERROR", message: "Forbidden" },
    });
  });

  it("一般的な Error → 500 INTERNAL_ERROR", async () => {
    const app = createApp(new Error("something broke"));
    const res = await app.request("/test");
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toEqual({
      error: { code: "INTERNAL_ERROR", message: "Internal server error" },
    });
  });

  it("エラーレスポンスは { error: { code, message } } 形式", async () => {
    const app = createApp(new AppError("CUSTOM", 422, "Custom error"));
    const res = await app.request("/test");
    expect(res.status).toBe(422);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body).toHaveProperty("error");
    expect(body.error).toHaveProperty("code");
    expect(body.error).toHaveProperty("message");
    expect(Object.keys(body)).toEqual(["error"]);
    expect(Object.keys(body.error)).toEqual(["code", "message"]);
  });
});

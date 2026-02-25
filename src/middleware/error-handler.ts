import { type Context } from "hono";
import { HTTPException } from "hono/http-exception";

export class AppError extends Error {
  constructor(
    public readonly code: string,
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
  }
}

export function errorHandler(err: Error, c: Context): Response {
  if (err instanceof AppError) {
    return c.json(
      { error: { code: err.code, message: err.message } },
      err.statusCode as any
    );
  }

  if (err instanceof HTTPException) {
    return c.json(
      { error: { code: "HTTP_ERROR", message: err.message } },
      err.status
    );
  }

  console.error("Unhandled error:", err);
  return c.json(
    { error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
    500
  );
}

export function notFound(message: string): AppError {
  return new AppError("NOT_FOUND", 404, message);
}

export function validationError(message: string): AppError {
  return new AppError("VALIDATION_ERROR", 400, message);
}

export function egovApiError(message: string): AppError {
  return new AppError("EGOV_API_ERROR", 502, message);
}

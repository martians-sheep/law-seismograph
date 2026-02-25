import { createMiddleware } from "hono/factory";

type MiddlewareEnv = { Bindings: { API_KEY: string } };

export const authMiddleware = createMiddleware<MiddlewareEnv>(async (c, next) => {
  if (c.req.path === "/health") {
    return next();
  }

  const apiKey = c.req.header("X-API-Key");
  if (!apiKey || apiKey !== c.env.API_KEY) {
    return c.json(
      { error: { code: "UNAUTHORIZED", message: "Invalid API key" } },
      401
    );
  }

  return next();
});

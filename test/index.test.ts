import { SELF } from "cloudflare:test";
import { describe, it, expect } from "vitest";

describe("Worker", () => {
  it("GET /health returns 200 ok", async () => {
    const response = await SELF.fetch("http://localhost/health");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string };
    expect(body.status).toBe("ok");
  });

  it("unauthenticated request returns 401", async () => {
    const response = await SELF.fetch("http://localhost/events");
    expect(response.status).toBe(401);
  });
});

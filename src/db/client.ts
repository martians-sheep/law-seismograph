import { createClient, type Client } from "@libsql/client/web";
import type { Env } from "../types/env";

export function createDb(env: Env): Client {
  return createClient({
    url: env.TURSO_URL,
    authToken: env.TURSO_AUTH_TOKEN,
  });
}

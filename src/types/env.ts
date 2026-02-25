export interface Env {
  // Secrets (wrangler secret put)
  TURSO_URL: string;
  TURSO_AUTH_TOKEN: string;
  API_KEY: string;
  SLACK_WEBHOOK_URL: string;

  // Vars (wrangler.toml [vars])
  ENVIRONMENT: string;
}

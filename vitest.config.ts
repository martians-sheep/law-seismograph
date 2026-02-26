import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig({
  test: {
    poolOptions: {
      workers: {
        wrangler: { configPath: "./wrangler.toml" },
        miniflare: {
          bindings: {
            API_KEY: "test-api-key",
            TURSO_URL: "http://localhost:8080",
            TURSO_AUTH_TOKEN: "test-token",
            SLACK_WEBHOOK_URL: "https://hooks.slack.com/test",
          },
        },
      },
    },
  },
});

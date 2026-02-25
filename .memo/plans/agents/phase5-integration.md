# Phase 5: 結合テスト・デプロイ

## 担当: 単独エージェント（順次実行）

## 目標
全エンドポイントの結合テストが通り、本番環境にデプロイされて `/health` が応答する状態。

## 前提
- Phase 0-4 が全て完了済み
- 全ユニットテストが通っている状態

## タスク一覧

### 5.1 結合テスト（Web API）

**ファイル:** `test/integration/api.test.ts`

**テスト内容:**

Miniflare（`@cloudflare/vitest-pool-workers`）を使った E2E テスト。
実際の Worker をローカルで起動し、HTTP リクエストを送ってレスポンスを検証する。

```typescript
import { env, createExecutionContext, waitOnExecutionContext, SELF } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

describe("Web API Integration", () => {
  // --- GET /health ---
  it("GET /health returns 200 without auth", async () => {
    const response = await SELF.fetch("http://localhost/health");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("ok");
  });

  // --- GET /events ---
  it("GET /events returns 401 without API key", async () => {
    const response = await SELF.fetch("http://localhost/events");
    expect(response.status).toBe(401);
  });

  it("GET /events returns events with valid API key", async () => {
    const response = await SELF.fetch("http://localhost/events", {
      headers: { "X-API-Key": env.API_KEY },
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toHaveProperty("events");
    expect(body).toHaveProperty("has_more");
  });

  it("GET /events validates YYYYMMDD format", async () => {
    const response = await SELF.fetch("http://localhost/events?from=invalid", {
      headers: { "X-API-Key": env.API_KEY },
    });
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("GET /events pagination works correctly", async () => {
    // テストデータを事前投入して、ページネーションを検証
  });

  // --- POST /events/:id/mark-notified ---
  it("POST /events/:id/mark-notified returns 404 for nonexistent", async () => {
    const response = await SELF.fetch("http://localhost/events/99999/mark-notified", {
      method: "POST",
      headers: { "X-API-Key": env.API_KEY },
    });
    expect(response.status).toBe(404);
  });

  // --- POST /run/fetch ---
  it("POST /run/fetch executes with from/to", async () => {
    // e-Gov API をモックした状態で実行
  });

  // --- POST /run/notify ---
  it("POST /run/notify returns notified count", async () => {
    // Slack webhook をモックした状態で実行
  });
});
```

**テストデータのセットアップ:**
- `beforeAll` で Turso（ローカル or テスト用）にマイグレーション適用
- テスト用イベントデータを INSERT
- テスト後にクリーンアップ

**外部サービスのモック:**
- e-Gov API: `vitest.mock` または MSW（Mock Service Worker）でHTTPリクエストをモック
- Slack Webhook: 同上

**Done定義:** 全結合テストが通る

---

### 5.2 scheduled handler 結合テスト

**ファイル:** `test/integration/scheduled.test.ts`

**テスト内容:**
- Cron Trigger 発火 → FetchService → NotifyService の一連フロー

```typescript
describe("Scheduled Handler Integration", () => {
  it("scheduled handler fetches and notifies", async () => {
    // 1. scheduled handler を実行
    // 2. fetch_runs にレコードが作成される
    // 3. law_update_events にイベントが保存される
    // 4. 通知が送信される（モック）
    // 5. notified_at が更新される
  });

  it("scheduled handler handles empty results", async () => {
    // e-Gov API が空を返す場合
  });

  it("scheduled handler recovers from partial failure", async () => {
    // 途中で e-Gov API がエラー → 部分成功
  });
});
```

**ローカルでの手動テスト方法:**

```bash
# wrangler dev でサーバー起動後
curl "http://localhost:8787/__scheduled?cron=0+21+*+*+*"
```

**Done定義:** テスト通過

---

### 5.3 GitHub Actions CI/CD

**ファイル:** `.github/workflows/deploy.yml`

```yaml
name: Deploy

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
          cache: "npm"
      - run: npm ci
      - run: npx tsc --noEmit
      - run: npx vitest run

  deploy:
    needs: test
    if: github.ref == 'refs/heads/main' && github.event_name == 'push'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
          cache: "npm"
      - run: npm ci
      - run: npx wrangler deploy
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
```

**必要な GitHub Secrets:**
- `CLOUDFLARE_API_TOKEN` — Cloudflare API トークン

**Done定義:** push to main でテスト → デプロイが自動実行される

---

### 5.4 本番デプロイ + シークレット設定

**手順:**

```bash
# 1. シークレット設定
npx wrangler secret put TURSO_URL
npx wrangler secret put TURSO_AUTH_TOKEN
npx wrangler secret put API_KEY
npx wrangler secret put SLACK_WEBHOOK_URL

# 2. Turso DB にマイグレーション適用
turso db shell <db-name> < src/db/migrations/001_init.sql

# 3. デプロイ
npx wrangler deploy

# 4. 動作確認
curl https://law-seismograph.<account>.workers.dev/health
```

**確認事項:**
- `/health` が 200 を返す
- APIキー認証が機能する
- DB 接続が正常（GET /events が空配列を返す）

**Done定義:** `/health` が本番環境で応答する

---

### 5.5 e-Gov API v2 実データ検証

**手順:**

```bash
# 1. 手動で増分取得を実行
curl -X POST https://law-seismograph.<account>.workers.dev/run/fetch \
  -H "X-API-Key: <key>" \
  -H "Content-Type: application/json" \
  -d '{"from": "20260217", "to": "20260224"}'

# 2. イベント確認
curl "https://law-seismograph.<account>.workers.dev/events?from=20260217&to=20260224" \
  -H "X-API-Key: <key>"

# 3. 通知テスト
curl -X POST https://law-seismograph.<account>.workers.dev/run/notify \
  -H "X-API-Key: <key>"
```

**確認事項:**
- e-Gov API からデータが正しく取得できるか
- レスポンスのパースが正しいか（仮IFとの差分確認）
- Slack に通知が届くか
- dedupe_key の重複排除が機能するか

**Done定義:** 実データで取得 → 保存 → 通知の一連が動作する

**注意:**
- e-Gov API v2 の仕様が仮IFと異なる場合、ここで修正が必要
- 修正が必要な場合は該当ファイル（`egov-client.ts`, `types/egov.ts` 等）を更新

---

## 成果物

```
test/
└── integration/
    ├── api.test.ts
    └── scheduled.test.ts
.github/
└── workflows/
    └── deploy.yml
```

## チェックリスト（デプロイ前）

- [ ] 全ユニットテスト通過
- [ ] 全結合テスト通過
- [ ] `npx tsc --noEmit` エラー0
- [ ] wrangler.toml の設定確認
- [ ] シークレットの値を準備（TURSO_URL, TURSO_AUTH_TOKEN, API_KEY, SLACK_WEBHOOK_URL）
- [ ] Turso DB 作成済み
- [ ] Slack Webhook URL 発行済み
- [ ] GitHub Secrets に CLOUDFLARE_API_TOKEN 設定済み

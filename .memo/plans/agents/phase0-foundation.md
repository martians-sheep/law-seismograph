# Phase 0: プロジェクト初期化・開発環境構築

## 担当: 単独エージェント（順次実行）

## 目標
`npx wrangler dev` でローカル起動でき、`npx vitest run` が空テストで通る状態。

## 前提
- プロジェクトルート: `/Users/sugiyamadaisuke/source/law-seismograph`
- 既存ファイル: `README.md` のみ（Initial commit 済み）
- `.memo/` は git 未追跡（計画ドキュメント用）

## タスク一覧

### 0.1 package.json 作成 + 依存パッケージインストール

```bash
npm init -y
```

**本番依存:**
- `hono` — ルーティング・ミドルウェア（Workers最適）
- `@libsql/client` — Turso DB接続（`/web` サブパス使用）

**開発依存:**
- `wrangler` — Cloudflare Workers CLI
- `typescript` — 型チェック
- `vitest` — テストフレームワーク
- `@cloudflare/vitest-pool-workers` — Workers テスト環境
- `@cloudflare/workers-types` — Workers 型定義

**Done定義:** `npm install` が成功する

---

### 0.2 tsconfig.json 作成

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ES2022",
    "moduleResolution": "bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "lib": ["ES2022"],
    "types": ["@cloudflare/workers-types", "@cloudflare/vitest-pool-workers"]
  },
  "include": ["src/**/*.ts", "test/**/*.ts"],
  "exclude": ["node_modules"]
}
```

**Done定義:** `npx tsc --noEmit` がエラー0

---

### 0.3 wrangler.toml 作成

```toml
name = "law-seismograph"
main = "src/index.ts"
compatibility_date = "2024-12-01"

[triggers]
crons = ["0 21 * * *"]  # JST 06:00

[vars]
ENVIRONMENT = "production"
```

**Done定義:** `npx wrangler dev` でローカル起動する

---

### 0.4 vitest.config.ts 作成

`@cloudflare/vitest-pool-workers` を使用した設定。

```typescript
import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig({
  test: {
    poolOptions: {
      workers: {
        wrangler: { configPath: "./wrangler.toml" },
      },
    },
  },
});
```

**Done定義:** `npx vitest run` が pass する（空テストまたはダミーテスト）

---

### 0.5 src/index.ts エントリポイント（スケルトン）

最小構成の Worker エントリポイント。

```typescript
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return new Response("ok");
  },
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // Phase 4 で実装
  },
};
```

**注意:** この時点では `Env` 型は仮定義でよい。Phase 1 で正式に定義される。

**Done定義:** `npx wrangler dev` でリクエスト受付可能

---

## 実行順序

```
0.1 → 0.2 ─┐
       0.3 ─┤→ 0.5
       0.4 ─┘
```

0.2, 0.3, 0.4 は 0.1 完了後に並列可能だが、同一エージェント内なので順次で問題ない。

## 成果物

```
law-seismograph/
├── package.json
├── package-lock.json
├── tsconfig.json
├── wrangler.toml
├── vitest.config.ts
├── src/
│   └── index.ts
└── node_modules/
```

## 次フェーズへの引き渡し
Phase 0 完了後、Phase 1 と Phase 2 が同時に開始可能になる。

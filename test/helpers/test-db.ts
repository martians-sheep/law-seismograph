import { vi } from "vitest";
import type { Client } from "@libsql/client/web";

export interface MockClient extends Client {
  execute: ReturnType<typeof vi.fn>;
  batch: ReturnType<typeof vi.fn>;
}

export function createMockClient(): MockClient {
  return {
    execute: vi.fn(),
    batch: vi.fn(),
    close: vi.fn(),
    closed: false,
    protocol: "http",
  } as unknown as MockClient;
}

export function makeResultSet(
  overrides: {
    columns?: string[];
    columnTypes?: string[];
    rows?: Record<string, unknown>[];
    rowsAffected?: number;
    lastInsertRowid?: bigint;
  } = {},
) {
  return {
    columns: overrides.columns ?? [],
    columnTypes: overrides.columnTypes ?? [],
    rows: overrides.rows ?? [],
    rowsAffected: overrides.rowsAffected ?? 0,
    lastInsertRowid: overrides.lastInsertRowid,
    toJSON() {
      return {};
    },
  };
}

export function makeEventRow(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 1,
    dedupe_key: "test-key",
    law_id: "law-001",
    law_title: "テスト法律",
    event_date: "20240101",
    event_type: "amendment",
    notified_at: null,
    raw_json: null,
    fetch_run_id: 1,
    created_at: "2024-01-01 00:00:00",
    ...overrides,
  };
}

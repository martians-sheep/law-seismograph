-- キーバリューストア（last_success_date等）
CREATE TABLE IF NOT EXISTS kv (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- バッチ実行ログ
CREATE TABLE IF NOT EXISTS fetch_runs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at  TEXT NOT NULL,
  finished_at TEXT,
  status      TEXT NOT NULL DEFAULT 'running',  -- running | success | partial | failed
  date_from   TEXT NOT NULL,                     -- YYYYMMDD
  date_to     TEXT NOT NULL,                     -- YYYYMMDD
  events_count INTEGER DEFAULT 0,
  error_message TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 法令更新イベント
CREATE TABLE IF NOT EXISTS law_update_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key  TEXT NOT NULL UNIQUE,
  law_id      TEXT NOT NULL,
  law_title   TEXT NOT NULL,
  event_date  TEXT NOT NULL,                      -- YYYYMMDD
  event_type  TEXT,
  notified_at TEXT,
  raw_json    TEXT,
  fetch_run_id INTEGER REFERENCES fetch_runs(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- インデックス
CREATE INDEX IF NOT EXISTS idx_events_notified ON law_update_events(notified_at);
CREATE INDEX IF NOT EXISTS idx_events_event_date ON law_update_events(event_date);
CREATE INDEX IF NOT EXISTS idx_events_created_at ON law_update_events(created_at);
CREATE INDEX IF NOT EXISTS idx_fetch_runs_status ON fetch_runs(status);

export interface EventRow {
  id: number;
  dedupe_key: string;
  law_id: string;
  law_title: string;
  event_date: string;
  event_type: string | null;
  notified_at: string | null;
  raw_json: string | null;
  fetch_run_id: number | null;
  created_at: string;
}

export interface NewEvent {
  dedupe_key: string;
  law_id: string;
  law_title: string;
  event_date: string;
  event_type: string | null;
  raw_json: string | null;
  fetch_run_id: number;
}

export interface FetchRunRow {
  id: number;
  started_at: string;
  finished_at: string | null;
  status: "running" | "success" | "partial" | "failed";
  date_from: string;
  date_to: string;
  events_count: number;
  error_message: string | null;
  created_at: string;
}

export interface KvRow {
  key: string;
  value: string;
  updated_at: string;
}

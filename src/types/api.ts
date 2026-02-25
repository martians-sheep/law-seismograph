// --- リクエスト ---
/** GET /events のクエリパラメータ */
export interface EventsQuery {
  from?: string;      // YYYYMMDD
  to?: string;        // YYYYMMDD
  notified?: "0" | "1";
  limit?: number;     // 1-100, default 20
  cursor?: string;    // base64エンコード済み
}

/** POST /run/fetch のリクエストボディ */
export interface RunFetchBody {
  from?: string;      // YYYYMMDD
  to?: string;        // YYYYMMDD
}

// --- レスポンス ---
export interface HealthResponse {
  status: "ok";
  timestamp: string;  // ISO8601
}

export interface EventItem {
  id: number;
  dedupe_key: string;
  law_id: string;
  law_title: string;
  event_date: string;
  event_type: string | null;
  notified_at: string | null;
  created_at: string;
}

export interface EventsResponse {
  events: EventItem[];
  next_cursor: string | null;
  has_more: boolean;
}

export interface MarkNotifiedResponse {
  ok: true;
  id: number;
  notified_at: string;
}

export interface RunFetchResponse {
  ok: true;
  run_id: number;
  events_count: number;
  date_from: string;
  date_to: string;
}

export interface RunNotifyResponse {
  ok: true;
  notified_count: number;
}

// --- エラー ---
export type ErrorCode =
  | "UNAUTHORIZED"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "EGOV_API_ERROR"
  | "INTERNAL_ERROR";

export interface ErrorResponse {
  error: {
    code: ErrorCode;
    message: string;
  };
}

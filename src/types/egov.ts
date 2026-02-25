/**
 * ⚠️ 確認事項: e-Gov API v2 の実際の仕様に基づいて修正が必要
 * 以下は仮のインターフェース定義
 */

/** e-Gov API v2 から取得する更新法令データ */
export interface EgovLawUpdate {
  lawId: string;        // TODO: confirm actual field name
  lawTitle: string;     // TODO: confirm actual field name
  updateType: string;   // TODO: confirm actual field name (新規制定/改正/廃止等)
  rawData: unknown;     // 元のレスポンスオブジェクト全体
}

/** e-Gov API v2 のレスポンス全体 */
export interface EgovApiResponse {
  // TODO: confirm actual response structure
  items: unknown[];
  totalCount?: number;
}

/** e-Gov API クライアントのインターフェース */
export interface EgovClient {
  /** 指定日の更新法令データを取得 */
  getUpdatedLaws(date: string): Promise<EgovLawUpdate[]>;
}

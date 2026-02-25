/** YYYYMMDD 形式のバリデーション */
export function isValidYYYYMMDD(s: string): boolean {
  if (!/^\d{8}$/.test(s)) return false;
  const year = parseInt(s.slice(0, 4), 10);
  const month = parseInt(s.slice(4, 6), 10);
  const day = parseInt(s.slice(6, 8), 10);
  if (month < 1 || month > 12) return false;
  if (day < 1) return false;
  // Validate day against actual days in that month
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= maxDay;
}

/** YYYYMMDD → Date オブジェクト変換 */
export function parseYYYYMMDD(s: string): Date {
  const year = parseInt(s.slice(0, 4), 10);
  const month = parseInt(s.slice(4, 6), 10) - 1;
  const day = parseInt(s.slice(6, 8), 10);
  return new Date(Date.UTC(year, month, day));
}

/** Date → YYYYMMDD 文字列変換 */
export function formatYYYYMMDD(d: Date): string {
  const year = d.getUTCFullYear().toString();
  const month = (d.getUTCMonth() + 1).toString().padStart(2, "0");
  const day = d.getUTCDate().toString().padStart(2, "0");
  return `${year}${month}${day}`;
}

/** 日付に n 日加算（YYYYMMDD → YYYYMMDD） */
export function addDays(dateStr: string, n: number): string {
  const d = parseYYYYMMDD(dateStr);
  d.setUTCDate(d.getUTCDate() + n);
  return formatYYYYMMDD(d);
}

/** from〜to の日付範囲を YYYYMMDD 配列で返す（両端含む） */
export function dateRange(from: string, to: string): string[] {
  const start = parseYYYYMMDD(from);
  const end = parseYYYYMMDD(to);
  const result: string[] = [];
  const current = new Date(start);
  while (current <= end) {
    result.push(formatYYYYMMDD(current));
    current.setUTCDate(current.getUTCDate() + 1);
  }
  return result;
}

/** 今日の日付を YYYYMMDD で返す（UTC基準） */
export function today(): string {
  return formatYYYYMMDD(new Date());
}

/** デフォルト開始日（today - 7日） */
export function getDefaultStartDate(): string {
  return addDays(today(), -7);
}

/** 3ヶ月制限ガード: 90日超なら today - 89 に調整 */
export function clampStartDate(startDate: string): {
  date: string;
  wasClamped: boolean;
} {
  const now = parseYYYYMMDD(today());
  const start = parseYYYYMMDD(startDate);
  const diffMs = now.getTime() - start.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays > 89) {
    return { date: addDays(today(), -89), wasClamped: true };
  }
  return { date: startDate, wasClamped: false };
}

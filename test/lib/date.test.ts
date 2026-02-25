import { describe, it, expect, vi, afterEach } from "vitest";
import {
  isValidYYYYMMDD,
  parseYYYYMMDD,
  formatYYYYMMDD,
  addDays,
  dateRange,
  today,
  getDefaultStartDate,
  clampStartDate,
} from "../../src/lib/date";

describe("isValidYYYYMMDD", () => {
  it("正常値を受け入れる", () => {
    expect(isValidYYYYMMDD("20260224")).toBe(true);
    expect(isValidYYYYMMDD("20260101")).toBe(true);
    expect(isValidYYYYMMDD("20261231")).toBe(true);
  });

  it("ハイフン区切りは不正", () => {
    expect(isValidYYYYMMDD("2026-02-24")).toBe(false);
  });

  it("存在しない月は不正", () => {
    expect(isValidYYYYMMDD("20261301")).toBe(false);
    expect(isValidYYYYMMDD("20260001")).toBe(false);
  });

  it("存在しない日は不正", () => {
    expect(isValidYYYYMMDD("20260230")).toBe(false);
    expect(isValidYYYYMMDD("20260132")).toBe(false);
    expect(isValidYYYYMMDD("20260100")).toBe(false);
  });

  it("文字列は不正", () => {
    expect(isValidYYYYMMDD("abc")).toBe(false);
    expect(isValidYYYYMMDD("abcdefgh")).toBe(false);
  });

  it("空文字列は不正", () => {
    expect(isValidYYYYMMDD("")).toBe(false);
  });

  it("うるう年の2月29日", () => {
    // 2024はうるう年
    expect(isValidYYYYMMDD("20240229")).toBe(true);
    // 2026はうるう年ではない
    expect(isValidYYYYMMDD("20260229")).toBe(false);
    // 2000はうるう年（400で割り切れる）
    expect(isValidYYYYMMDD("20000229")).toBe(true);
    // 1900はうるう年ではない（100で割り切れるが400では割り切れない）
    expect(isValidYYYYMMDD("19000229")).toBe(false);
  });

  it("2月28日は常に有効", () => {
    expect(isValidYYYYMMDD("20260228")).toBe(true);
    expect(isValidYYYYMMDD("20240228")).toBe(true);
  });
});

describe("parseYYYYMMDD", () => {
  it("正常に変換できる", () => {
    const d = parseYYYYMMDD("20260224");
    expect(d.getUTCFullYear()).toBe(2026);
    expect(d.getUTCMonth()).toBe(1); // 0-indexed
    expect(d.getUTCDate()).toBe(24);
  });

  it("月末の日付を正しく変換する", () => {
    const d = parseYYYYMMDD("20260228");
    expect(d.getUTCFullYear()).toBe(2026);
    expect(d.getUTCMonth()).toBe(1);
    expect(d.getUTCDate()).toBe(28);
  });

  it("うるう年の2月29日を正しく変換する", () => {
    const d = parseYYYYMMDD("20240229");
    expect(d.getUTCFullYear()).toBe(2024);
    expect(d.getUTCMonth()).toBe(1);
    expect(d.getUTCDate()).toBe(29);
  });

  it("年初を正しく変換する", () => {
    const d = parseYYYYMMDD("20260101");
    expect(d.getUTCFullYear()).toBe(2026);
    expect(d.getUTCMonth()).toBe(0);
    expect(d.getUTCDate()).toBe(1);
  });

  it("年末を正しく変換する", () => {
    const d = parseYYYYMMDD("20261231");
    expect(d.getUTCFullYear()).toBe(2026);
    expect(d.getUTCMonth()).toBe(11);
    expect(d.getUTCDate()).toBe(31);
  });
});

describe("formatYYYYMMDD", () => {
  it("Date → YYYYMMDD に変換する", () => {
    const d = new Date(Date.UTC(2026, 1, 24));
    expect(formatYYYYMMDD(d)).toBe("20260224");
  });

  it("1桁の月・日をゼロ埋めする", () => {
    const d = new Date(Date.UTC(2026, 0, 5));
    expect(formatYYYYMMDD(d)).toBe("20260105");
  });

  it("年末を正しく変換する", () => {
    const d = new Date(Date.UTC(2026, 11, 31));
    expect(formatYYYYMMDD(d)).toBe("20261231");
  });
});

describe("addDays", () => {
  it("+1日", () => {
    expect(addDays("20260224", 1)).toBe("20260225");
  });

  it("-1日", () => {
    expect(addDays("20260224", -1)).toBe("20260223");
  });

  it("月跨ぎ（2月→3月）", () => {
    expect(addDays("20260228", 1)).toBe("20260301");
  });

  it("月跨ぎ（3月→2月、逆方向）", () => {
    expect(addDays("20260301", -1)).toBe("20260228");
  });

  it("年跨ぎ（12月→1月）", () => {
    expect(addDays("20261231", 1)).toBe("20270101");
  });

  it("年跨ぎ（1月→12月、逆方向）", () => {
    expect(addDays("20270101", -1)).toBe("20261231");
  });

  it("うるう年の月跨ぎ（2月29日→3月1日）", () => {
    expect(addDays("20240229", 1)).toBe("20240301");
  });

  it("うるう年でない年の2月28日→3月1日", () => {
    expect(addDays("20260228", 1)).toBe("20260301");
  });

  it("+0日は変化なし", () => {
    expect(addDays("20260224", 0)).toBe("20260224");
  });

  it("大きな加算（+365日）", () => {
    expect(addDays("20260101", 365)).toBe("20270101");
  });
});

describe("dateRange", () => {
  it("同日は1要素", () => {
    const result = dateRange("20260224", "20260224");
    expect(result).toEqual(["20260224"]);
  });

  it("3日間は3要素", () => {
    const result = dateRange("20260224", "20260226");
    expect(result).toEqual(["20260224", "20260225", "20260226"]);
  });

  it("from > to は空配列", () => {
    const result = dateRange("20260226", "20260224");
    expect(result).toEqual([]);
  });

  it("月跨ぎの範囲", () => {
    const result = dateRange("20260228", "20260302");
    expect(result).toEqual([
      "20260228",
      "20260301",
      "20260302",
    ]);
  });

  it("年跨ぎの範囲", () => {
    const result = dateRange("20261230", "20270102");
    expect(result).toEqual([
      "20261230",
      "20261231",
      "20270101",
      "20270102",
    ]);
  });
});

describe("today", () => {
  it("8文字のYYYYMMDD形式を返す", () => {
    const t = today();
    expect(t).toHaveLength(8);
    expect(isValidYYYYMMDD(t)).toBe(true);
  });
});

describe("getDefaultStartDate", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("today - 7日を返す", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 1, 24)));
    expect(getDefaultStartDate()).toBe("20260217");
    vi.useRealTimers();
  });

  it("月跨ぎ: 3月3日の7日前は2月24日", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 2, 3)));
    expect(getDefaultStartDate()).toBe("20260224");
    vi.useRealTimers();
  });

  it("年跨ぎ: 1月5日の7日前は12月29日", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2027, 0, 5)));
    expect(getDefaultStartDate()).toBe("20261229");
    vi.useRealTimers();
  });
});

describe("clampStartDate", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("89日以内はそのまま返す", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 1, 24)));
    // 89日前 = 2025-11-27
    const startDate = addDays("20260224", -89);
    const result = clampStartDate(startDate);
    expect(result.wasClamped).toBe(false);
    expect(result.date).toBe(startDate);
    vi.useRealTimers();
  });

  it("ちょうど89日前はクランプされない", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 1, 24)));
    const startDate = addDays("20260224", -89);
    const result = clampStartDate(startDate);
    expect(result.wasClamped).toBe(false);
    vi.useRealTimers();
  });

  it("90日超はクランプされる", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 1, 24)));
    const startDate = addDays("20260224", -90);
    const result = clampStartDate(startDate);
    expect(result.wasClamped).toBe(true);
    expect(result.date).toBe(addDays("20260224", -89));
    vi.useRealTimers();
  });

  it("大幅に過去の日付はクランプされる", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 1, 24)));
    const result = clampStartDate("20250101");
    expect(result.wasClamped).toBe(true);
    expect(result.date).toBe(addDays("20260224", -89));
    vi.useRealTimers();
  });

  it("当日はクランプされない", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 1, 24)));
    const result = clampStartDate("20260224");
    expect(result.wasClamped).toBe(false);
    expect(result.date).toBe("20260224");
    vi.useRealTimers();
  });

  it("1日前はクランプされない", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 1, 24)));
    const result = clampStartDate("20260223");
    expect(result.wasClamped).toBe(false);
    expect(result.date).toBe("20260223");
    vi.useRealTimers();
  });

  it("月跨ぎのクランプ", () => {
    vi.useFakeTimers();
    // 3月1日の89日前は12月2日
    vi.setSystemTime(new Date(Date.UTC(2026, 2, 1)));
    const result = clampStartDate("20251101");
    expect(result.wasClamped).toBe(true);
    expect(result.date).toBe(addDays("20260301", -89));
    vi.useRealTimers();
  });

  it("年跨ぎのクランプ", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 0, 15)));
    const result = clampStartDate("20250801");
    expect(result.wasClamped).toBe(true);
    expect(result.date).toBe(addDays("20260115", -89));
    vi.useRealTimers();
  });
});

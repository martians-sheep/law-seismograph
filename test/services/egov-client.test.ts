import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EgovApiClient } from "../../src/services/egov-client";

// Mock fetch globally
const mockFetch = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", mockFetch);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText: status === 200 ? "OK" : `Error ${status}`,
    headers: { "Content-Type": "application/json" },
  });
}

describe("EgovApiClient", () => {
  let client: EgovApiClient;

  beforeEach(() => {
    // Use 0ms backoff for instant retries in tests
    client = new EgovApiClient({ maxRetries: 3, timeoutMs: 10_000, backoffBaseMs: 0 });
  });

  describe("getUpdatedLaws - 正常系", () => {
    it("正常レスポンスをパースして返す", async () => {
      const responseBody = {
        items: [
          { lawId: "law-001", lawTitle: "民法", updateType: "amendment" },
          { lawId: "law-002", lawTitle: "刑法", updateType: "new" },
        ],
        totalCount: 2,
      };

      mockFetch.mockResolvedValueOnce(makeJsonResponse(responseBody));

      const result = await client.getUpdatedLaws("20240101");

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        lawId: "law-001",
        lawTitle: "民法",
        updateType: "amendment",
        rawData: {
          lawId: "law-001",
          lawTitle: "民法",
          updateType: "amendment",
        },
      });
      expect(result[1].lawId).toBe("law-002");
    });

    it("空の items を正常に処理する", async () => {
      mockFetch.mockResolvedValueOnce(
        makeJsonResponse({ items: [], totalCount: 0 }),
      );

      const result = await client.getUpdatedLaws("20240101");

      expect(result).toEqual([]);
    });

    it("正しい URL で fetch を呼ぶ", async () => {
      mockFetch.mockResolvedValueOnce(
        makeJsonResponse({ items: [] }),
      );

      await client.getUpdatedLaws("20240315");

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const calledUrl = mockFetch.mock.calls[0][0];
      expect(calledUrl).toBe(
        "https://laws.e-gov.go.jp/api/v2/updated?date=20240315",
      );
    });
  });

  describe("getUpdatedLaws - リトライ（5xx）", () => {
    it("500 エラー後にリトライして成功する", async () => {
      mockFetch
        .mockResolvedValueOnce(makeJsonResponse(null, 500))
        .mockResolvedValueOnce(makeJsonResponse({ items: [] }));

      const result = await client.getUpdatedLaws("20240101");

      expect(result).toEqual([]);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it("3回リトライ後に失敗する", async () => {
      // Initial + 3 retries = 4 calls
      mockFetch
        .mockResolvedValueOnce(makeJsonResponse(null, 500))
        .mockResolvedValueOnce(makeJsonResponse(null, 502))
        .mockResolvedValueOnce(makeJsonResponse(null, 503))
        .mockResolvedValueOnce(makeJsonResponse(null, 500));

      await expect(client.getUpdatedLaws("20240101")).rejects.toThrow(
        "e-Gov API error: 500",
      );
      expect(mockFetch).toHaveBeenCalledTimes(4);
    });
  });

  describe("getUpdatedLaws - 4xx エラー", () => {
    it("400 エラーはリトライせず即エラー", async () => {
      mockFetch.mockResolvedValueOnce(makeJsonResponse(null, 400));

      await expect(client.getUpdatedLaws("20240101")).rejects.toThrow(
        "e-Gov API error: 400",
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("404 エラーはリトライせず即エラー", async () => {
      mockFetch.mockResolvedValueOnce(makeJsonResponse(null, 404));

      await expect(client.getUpdatedLaws("20240101")).rejects.toThrow(
        "e-Gov API error: 404",
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("429 エラーはリトライせず即エラー", async () => {
      mockFetch.mockResolvedValueOnce(makeJsonResponse(null, 429));

      await expect(client.getUpdatedLaws("20240101")).rejects.toThrow(
        "e-Gov API error: 429",
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe("getUpdatedLaws - タイムアウト", () => {
    it("タイムアウト後にリトライして成功する", async () => {
      const abortError = new DOMException("The operation was aborted.", "AbortError");

      mockFetch
        .mockRejectedValueOnce(abortError)
        .mockResolvedValueOnce(makeJsonResponse({ items: [] }));

      const result = await client.getUpdatedLaws("20240101");

      expect(result).toEqual([]);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it("タイムアウトが全リトライで発生すると失敗する", async () => {
      const abortError = new DOMException("The operation was aborted.", "AbortError");

      mockFetch
        .mockRejectedValueOnce(abortError)
        .mockRejectedValueOnce(abortError)
        .mockRejectedValueOnce(abortError)
        .mockRejectedValueOnce(abortError);

      await expect(client.getUpdatedLaws("20240101")).rejects.toThrow(
        "The operation was aborted.",
      );
      expect(mockFetch).toHaveBeenCalledTimes(4);
    });
  });

  describe("getUpdatedLaws - レスポンスパースエラー", () => {
    it("null レスポンスでパースエラー", async () => {
      mockFetch.mockResolvedValueOnce(makeJsonResponse(null));

      await expect(client.getUpdatedLaws("20240101")).rejects.toThrow(
        "e-Gov API: invalid response format",
      );
    });

    it("items が配列でない場合にパースエラー", async () => {
      mockFetch.mockResolvedValueOnce(
        makeJsonResponse({ items: "not-array" }),
      );

      await expect(client.getUpdatedLaws("20240101")).rejects.toThrow(
        "e-Gov API: response.items is not an array",
      );
    });

    it("items プロパティがない場合にパースエラー", async () => {
      mockFetch.mockResolvedValueOnce(
        makeJsonResponse({ data: [] }),
      );

      await expect(client.getUpdatedLaws("20240101")).rejects.toThrow(
        "e-Gov API: response.items is not an array",
      );
    });
  });

  describe("AbortController signal", () => {
    it("fetch に signal が渡される", async () => {
      mockFetch.mockResolvedValueOnce(makeJsonResponse({ items: [] }));

      await client.getUpdatedLaws("20240101");

      const options = mockFetch.mock.calls[0][1] as RequestInit;
      expect(options.signal).toBeInstanceOf(AbortSignal);
    });
  });

  describe("ネットワークエラー", () => {
    it("非 AbortError のネットワークエラーはリトライせず即エラー", async () => {
      mockFetch.mockRejectedValueOnce(new TypeError("fetch failed"));

      await expect(client.getUpdatedLaws("20240101")).rejects.toThrow(
        "fetch failed",
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });
});

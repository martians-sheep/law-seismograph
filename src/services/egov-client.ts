import type { EgovClient, EgovLawUpdate, EgovApiResponse } from "../types/egov";

/**
 * e-Gov API v2 クライアント実装
 *
 * TODO: e-Gov API v2 の正式リリース後に以下を確認・修正:
 * - baseUrl
 * - エンドポイントパス・パラメータ
 * - レスポンス構造のパース処理
 */
export class EgovApiClient implements EgovClient {
  // TODO: confirm actual base URL
  private readonly baseUrl = "https://laws.e-gov.go.jp/api/v2";
  private readonly maxRetries: number;
  private readonly timeoutMs: number;
  private readonly backoffBaseMs: number;

  constructor(options?: {
    maxRetries?: number;
    timeoutMs?: number;
    backoffBaseMs?: number;
  }) {
    this.maxRetries = options?.maxRetries ?? 3;
    this.timeoutMs = options?.timeoutMs ?? 10_000;
    this.backoffBaseMs = options?.backoffBaseMs ?? 1000;
  }

  async getUpdatedLaws(date: string): Promise<EgovLawUpdate[]> {
    // TODO: confirm actual endpoint and parameters
    const url = `${this.baseUrl}/updated?date=${date}`;
    const response = await this.fetchWithRetry(url);
    const data: unknown = await response.json();
    return this.parseResponse(data);
  }

  private async fetchWithRetry(url: string): Promise<Response> {
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

        const response = await fetch(url, { signal: controller.signal });
        clearTimeout(timeout);

        if (response.ok) return response;

        if (response.status >= 500 && attempt < this.maxRetries) {
          await this.backoff(attempt);
          continue;
        }

        throw new Error(
          `e-Gov API error: ${response.status} ${response.statusText}`,
        );
      } catch (e) {
        if (attempt >= this.maxRetries) throw e;
        if (e instanceof DOMException && e.name === "AbortError") {
          await this.backoff(attempt);
          continue;
        }
        throw e;
      }
    }
    throw new Error("Unreachable");
  }

  private async backoff(attempt: number): Promise<void> {
    const delay = Math.min(this.backoffBaseMs * 2 ** attempt, 10_000);
    await new Promise((r) => setTimeout(r, delay));
  }

  private parseResponse(data: unknown): EgovLawUpdate[] {
    // TODO: confirm actual response structure and implement full parsing
    if (data == null || typeof data !== "object") {
      throw new Error("e-Gov API: invalid response format");
    }

    const response = data as EgovApiResponse;
    if (!Array.isArray(response.items)) {
      throw new Error("e-Gov API: response.items is not an array");
    }

    return response.items.map((item) => {
      const record = item as Record<string, unknown>;
      // TODO: confirm actual field names
      return {
        lawId: String(record.lawId ?? ""),
        lawTitle: String(record.lawTitle ?? ""),
        updateType: String(record.updateType ?? "unknown"),
        rawData: item,
      };
    });
  }
}

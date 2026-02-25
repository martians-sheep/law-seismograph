import { describe, it, expect } from "vitest";
import { ok, err, isOk, isErr, type Result } from "../../src/lib/result";

describe("ok", () => {
  it("ok(42) は { ok: true, value: 42 } を返す", () => {
    const result = ok(42);
    expect(result).toEqual({ ok: true, value: 42 });
  });

  it("ok(文字列) を返す", () => {
    const result = ok("hello");
    expect(result).toEqual({ ok: true, value: "hello" });
  });

  it("ok(null) を返す", () => {
    const result = ok(null);
    expect(result).toEqual({ ok: true, value: null });
  });
});

describe("err", () => {
  it("err(Error) は { ok: false, error: Error } を返す", () => {
    const error = new Error("fail");
    const result = err(error);
    expect(result).toEqual({ ok: false, error });
    expect(result.ok).toBe(false);
  });

  it("err(文字列) を返す", () => {
    const result = err("something went wrong");
    expect(result).toEqual({ ok: false, error: "something went wrong" });
  });
});

describe("isOk", () => {
  it("ok の場合 true を返す", () => {
    const result = ok(42);
    expect(isOk(result)).toBe(true);
  });

  it("err の場合 false を返す", () => {
    const result = err(new Error("fail"));
    expect(isOk(result)).toBe(false);
  });

  it("型ガードとして機能する", () => {
    const result: Result<number, Error> = ok(42);
    if (isOk(result)) {
      // 型推論で result.value にアクセスできる
      const _value: number = result.value;
      expect(_value).toBe(42);
    }
  });
});

describe("isErr", () => {
  it("err の場合 true を返す", () => {
    const result = err(new Error("fail"));
    expect(isErr(result)).toBe(true);
  });

  it("ok の場合 false を返す", () => {
    const result = ok(42);
    expect(isErr(result)).toBe(false);
  });

  it("型ガードとして機能する", () => {
    const result: Result<number, Error> = err(new Error("fail"));
    if (isErr(result)) {
      // 型推論で result.error にアクセスできる
      const _error: Error = result.error;
      expect(_error.message).toBe("fail");
    }
  });
});

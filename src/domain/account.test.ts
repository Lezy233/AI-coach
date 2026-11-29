import { describe, expect, it } from "vitest";
import { parseAccountInput, verifyLuoguAccountInput } from "./account";

describe("parseAccountInput", () => {
  it("accepts Codeforces handles and profile URLs", () => {
    expect(parseAccountInput("Codeforces", "https://codeforces.com/profile/tourist")).toBe("tourist");
    expect(parseAccountInput("Codeforces", "codeforces.com/profile/Tourist")).toBe("Tourist");
    expect(parseAccountInput("Codeforces", "  tourist  ")).toBe("tourist");
    expect(parseAccountInput("Codeforces", "@tourist")).toBe("tourist");
  });

  it("rejects Codeforces input outside the allowed character set", () => {
    expect(parseAccountInput("Codeforces", "tour ist")).toBeNull();
    expect(parseAccountInput("Codeforces", "!!")).toBeNull();
    expect(parseAccountInput("Codeforces", "")).toBeNull();
    expect(parseAccountInput("Codeforces", "   ")).toBeNull();
  });

  it("extracts the AtCoder user id from profile URLs", () => {
    expect(parseAccountInput("AtCoder", "https://atcoder.jp/users/chokudai")).toBe("chokudai");
    expect(parseAccountInput("AtCoder", "https://atcoder.jp/users/tourist/")).toBe("tourist");
    expect(parseAccountInput("AtCoder", "tourist")).toBe("tourist");
  });

  it("normalises the Luogu uid", () => {
    expect(parseAccountInput("Luogu", "https://www.luogu.com.cn/user/851600")).toBe("851600");
    expect(parseAccountInput("Luogu", "https://www.luogu.com.cn/user/851600/record")).toBe("851600");
    expect(parseAccountInput("Luogu", "007")).toBe("7");
    expect(parseAccountInput("Luogu", "0")).toBeNull();
    expect(parseAccountInput("Luogu", "abc")).toBeNull();
  });
});

describe("verifyLuoguAccountInput", () => {
  it("returns a bound account for a valid uid", () => {
    const result = verifyLuoguAccountInput("851600");

    if (!result.ok) {
      throw new Error("expected a successful verification");
    }

    expect(result.account.platform).toBe("Luogu");
    expect(result.account.handle).toBe("851600");
    expect(result.account.profile).toEqual({ platform: "Luogu", uid: 851600 });
  });

  it("reports invalid input without touching the network", () => {
    const result = verifyLuoguAccountInput("abc");

    if (result.ok) {
      throw new Error("expected a failure");
    }

    expect(result.failure.reason).toBe("invalid-input");
  });
});

import { describe, expect, it, vi } from "vitest";
import { verifyCodeforcesAccount } from "./verify";

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function mockFetch(response: Response) {
  return vi.fn(async (input: RequestInfo | URL) => {
    // 保留入参以便断言请求地址；这里不关心它的值
    void input;
    return response;
  });
}

describe("verifyCodeforcesAccount", () => {
  it("stores the canonical handle echoed by the platform", async () => {
    const mock = mockFetch(jsonResponse({
      status: "OK",
      result: [
        {
          handle: "tourist",
          rating: 3408,
          maxRating: 4009,
          rank: "legendary grandmaster",
          organization: "ITMO University",
          avatar: "https://userpic.codeforces.org/422/avatar/x.jpg",
        },
      ],
    }));

    const result = await verifyCodeforcesAccount("TOURIST", {
      fetchImpl: mock as unknown as typeof fetch,
    });

    if (!result.ok) {
      throw new Error(`expected success, got ${result.failure.message}`);
    }

    // 请求按用户输入原样发出，落库用接口回显值
    expect(String(mock.mock.calls[0][0])).toContain("handles=TOURIST");
    expect(result.account.handle).toBe("tourist");
    expect(result.account.input).toBe("TOURIST");
    expect(result.account.profile).toMatchObject({
      platform: "Codeforces",
      rating: 3408,
      maxRating: 4009,
      rank: "legendary grandmaster",
      organization: "ITMO University",
    });
  });

  it("treats status OK with an empty result as not found", async () => {
    const mock = mockFetch(jsonResponse({ status: "OK", result: [] }));

    const result = await verifyCodeforcesAccount("zzzznotexist", {
      fetchImpl: mock as unknown as typeof fetch,
    });

    if (result.ok) {
      throw new Error("expected a failure");
    }

    expect(result.failure.reason).toBe("not-found");
  });

  it("surfaces the platform comment when status is FAILED", async () => {
    const mock = mockFetch(jsonResponse({
      status: "FAILED",
      comment: "handles: User with handle zzzz not found",
    }));

    const result = await verifyCodeforcesAccount("zzzz", {
      fetchImpl: mock as unknown as typeof fetch,
    });

    if (result.ok) {
      throw new Error("expected a failure");
    }

    expect(result.failure.reason).toBe("not-found");
    expect(result.failure.message).toContain("User with handle zzzz not found");
  });

  it("reads the failure body even when the status code is 400", async () => {
    // 【实测 2026-11-30】查不到用户时 Codeforces 返回 HTTP 400 + status: FAILED，
    // 若只看状态码会把它误报成网络错误
    const mock = mockFetch(jsonResponse({
      status: "FAILED",
      comment: "handles: User with handle zzzz_not_exist_9999 not found",
    }, 400));

    const result = await verifyCodeforcesAccount("zzzz_not_exist_9999", {
      fetchImpl: mock as unknown as typeof fetch,
    });

    if (result.ok) {
      throw new Error("expected a failure");
    }

    expect(result.failure.reason).toBe("not-found");
    expect(result.failure.message).toContain("not found");
  });

  it("reports non-2xx responses as network failures", async () => {
    const mock = mockFetch(jsonResponse({}, 503));

    const result = await verifyCodeforcesAccount("tourist", {
      fetchImpl: mock as unknown as typeof fetch,
    });

    if (result.ok) {
      throw new Error("expected a failure");
    }

    expect(result.failure.reason).toBe("network");
    expect(result.failure.message).toContain("503");
  });

  it("reports unparsable bodies as bad responses", async () => {
    const broken = {
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    } as unknown as Response;
    const mock = mockFetch(broken);

    const result = await verifyCodeforcesAccount("tourist", {
      fetchImpl: mock as unknown as typeof fetch,
    });

    if (result.ok) {
      throw new Error("expected a failure");
    }

    expect(result.failure.reason).toBe("bad-response");
  });

  it("rejects malformed input before sending a request", async () => {
    const mock = mockFetch(jsonResponse({ status: "OK", result: [] }));

    const result = await verifyCodeforcesAccount("tour ist", {
      fetchImpl: mock as unknown as typeof fetch,
    });

    if (result.ok) {
      throw new Error("expected a failure");
    }

    expect(result.failure.reason).toBe("invalid-input");
    expect(mock.mock.calls).toHaveLength(0);
  });
});

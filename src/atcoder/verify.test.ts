import { describe, expect, it, vi } from "vitest";
import { verifyAtCoderAccount } from "./verify";

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

type Routes = {
  submissions: () => Response;
  acRank?: () => Response;
};

function mockFetch({ submissions, acRank }: Routes) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);

    if (url.includes("/user/submissions")) {
      return submissions();
    }

    if (url.includes("/user/ac_rank")) {
      if (acRank === undefined) {
        throw new Error(`unexpected ac_rank request: ${url}`);
      }

      return acRank();
    }

    throw new Error(`unexpected request: ${url}`);
  });
}

describe("verifyAtCoderAccount", () => {
  it("takes the canonical user id from the submission echo", async () => {
    const mock = mockFetch({
      submissions: () => jsonResponse([
        { id: 1, epoch_second: 1472990942, user_id: "tourist" },
        { id: 2, epoch_second: 1472991000, user_id: "tourist" },
      ]),
      acRank: () => jsonResponse({ count: 1058, rank: 4525 }),
    });

    const result = await verifyAtCoderAccount("Tourist", {
      fetchImpl: mock as unknown as typeof fetch,
    });

    if (!result.ok) {
      throw new Error(`expected success, got ${result.failure.message}`);
    }

    expect(String(mock.mock.calls[0][0])).toContain("user=Tourist");
    expect(String(mock.mock.calls[0][0])).toContain("from_second=0");
    expect(result.account.handle).toBe("tourist");
    expect(result.account.input).toBe("Tourist");
    expect(result.account.profile).toMatchObject({
      platform: "AtCoder",
      userId: "tourist",
      acCount: 1058,
      acRank: 4525,
      sampledSubmissions: 2,
      sampledTruncated: false,
    });
  });

  it("keeps the account when AC stats are unavailable", async () => {
    const mock = mockFetch({
      submissions: () => jsonResponse([
        { id: 1, epoch_second: 1472990942, user_id: "tourist" },
      ]),
      acRank: () => jsonResponse({}, 500),
    });

    const result = await verifyAtCoderAccount("tourist", {
      fetchImpl: mock as unknown as typeof fetch,
    });

    if (!result.ok) {
      throw new Error("expected success");
    }

    expect(result.account.profile).toMatchObject({
      platform: "AtCoder",
      acCount: null,
      acRank: null,
    });
  });

  it("falls back to task count when the user has no visible submissions", async () => {
    const mock = mockFetch({
      submissions: () => jsonResponse([]),
      acRank: () => jsonResponse({ count: 3, rank: 120000 }),
    });

    const result = await verifyAtCoderAccount("fresh_user", {
      fetchImpl: mock as unknown as typeof fetch,
    });

    if (!result.ok) {
      throw new Error("expected success");
    }

    expect(result.account.handle).toBe("fresh_user");
    expect(result.account.profile).toMatchObject({
      platform: "AtCoder",
      acCount: 3,
      sampledSubmissions: 0,
      firstSubmitAt: null,
    });
  });

  it("reports not found when both endpoints deny the user", async () => {
    const mock = mockFetch({
      submissions: () => jsonResponse([]),
      acRank: () => jsonResponse({ error: "not found" }, 404),
    });

    const result = await verifyAtCoderAccount("zzzz_not_exist", {
      fetchImpl: mock as unknown as typeof fetch,
    });

    if (result.ok) {
      throw new Error("expected a failure");
    }

    expect(result.failure.reason).toBe("not-found");
  });

  it("rejects a submissions payload that breaks the contract", async () => {
    const mock = mockFetch({
      submissions: () => jsonResponse([{ id: 1, user_id: "tourist" }]),
    });

    const result = await verifyAtCoderAccount("tourist", {
      fetchImpl: mock as unknown as typeof fetch,
    });

    if (result.ok) {
      throw new Error("expected a failure");
    }

    expect(result.failure.reason).toBe("bad-response");
    expect(result.failure.message).toContain("epoch_second");
  });

  it("reports network failures", async () => {
    const mock = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    const result = await verifyAtCoderAccount("tourist", {
      fetchImpl: mock as unknown as typeof fetch,
    });

    if (result.ok) {
      throw new Error("expected a failure");
    }

    expect(result.failure.reason).toBe("network");
  });
});

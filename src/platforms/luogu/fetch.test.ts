import { afterEach, describe, expect, it, vi } from "vitest";
import record1 from "../../test/fixtures/1.json";
import record2 from "../../test/fixtures/2.json";
import record3 from "../../test/fixtures/3.json";
import record4 from "../../test/fixtures/4.json";
import { fetchSubmissions } from "./fetch";

function envelope(
  result: unknown,
  count: number,
  perPage: number,
) {
  return {
    template: "record.list",
    status: 200,
    user: { uid: 851600 },
    data: {
      records: {
        count,
        perPage,
        result,
      },
    },
  };
}

function mockJsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as Response;
}

function mockPagedFetch(pages: unknown[]) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(
    async (input) => {
      const page = Number(new URL(String(input)).searchParams.get("page"));
      return mockJsonResponse(pages[page - 1]);
    },
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("fetchSubmissions page and collection validation", () => {
  it("accepts a short page as the last page", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      mockJsonResponse(envelope([record1, record2], 2, 20)),
    );

    const submissions = await fetchSubmissions(851600, {
      baseUrl: "https://www.luogu.com.cn",
    });

    expect(submissions).toHaveLength(2);
  });

  it("fetches every page and reports record progress", async () => {
    const fetchMock = mockPagedFetch([
      envelope([record1, record2], 4, 2),
      envelope([record3, record4], 4, 2),
      envelope([], 4, 2),
    ]);
    const onProgress = vi.fn();

    const submissions = await fetchSubmissions(851600, {
      baseUrl: "https://www.luogu.com.cn",
      onProgress,
    });

    expect(submissions.map((submission) => submission.submitId)).toStrictEqual([
      record1.id,
      record2.id,
      record3.id,
      record4.id,
    ]);
    expect(onProgress).toHaveBeenNthCalledWith(1, { fetched: 2, total: 4 });
    expect(onProgress).toHaveBeenNthCalledWith(2, { fetched: 4, total: 4 });
    // 末页恰好满页，必须再探一页空页才能确认到底；count 与页数同等对待，不参与终止
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("keeps every row when count lags behind the list", async () => {
    // 真实形态：count 是缓存计数器，实测 1955 对列表 1957。
    // 旧实现按 ceil(count/perPage) 算终止页会提前停止，按 count 算末页行数会误报。
    const fetchMock = mockPagedFetch([
      envelope([record1, record2], 3, 2),
      envelope([record3, record4], 3, 2),
      envelope([], 3, 2),
    ]);
    const onProgress = vi.fn();

    const submissions = await fetchSubmissions(851600, {
      baseUrl: "https://www.luogu.com.cn",
      onProgress,
    });

    expect(submissions.map((submission) => submission.submitId)).toStrictEqual([
      record1.id,
      record2.id,
      record3.id,
      record4.id,
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    // 进度分母跟不上实际条数时取已抓条数，避免 4/3 倒挂
    expect(onProgress).toHaveBeenLastCalledWith({ fetched: 4, total: 4 });
  });

  it("tolerates count being refreshed while paging", async () => {
    mockPagedFetch([
      envelope([record1, record2], 4, 2),
      envelope([record3, record4], 5, 2),
      envelope([], 5, 2),
    ]);

    const submissions = await fetchSubmissions(851600, {
      baseUrl: "https://www.luogu.com.cn",
    });

    expect(submissions).toHaveLength(4);
  });

  it("stops an incremental fetch at the known maximum ID", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      mockJsonResponse(envelope([record1, record2], 3, 2)),
    );
    const onProgress = vi.fn();

    const submissions = await fetchSubmissions(851600, {
      baseUrl: "https://www.luogu.com.cn",
      knownMaxId: record2.id,
      onProgress,
    });

    expect(submissions.map((submission) => submission.submitId)).toStrictEqual([
      record1.id,
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onProgress).toHaveBeenCalledWith({ fetched: 1, total: 3 });
  });

  it("stops before the next page when aborted", async () => {
    const controller = new AbortController();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => {
        controller.abort();
        return mockJsonResponse(envelope([record1], 2, 1));
      },
    );

    await expect(
      fetchSubmissions(851600, {
        baseUrl: "https://www.luogu.com.cn",
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("deduplicates rows that repeat across pages", async () => {
    // 抓取期间有新提交插入会让 offset 整体后移，相邻页出现重复行；不得因此中断或重复落库
    mockPagedFetch([
      envelope([record1, record2], 4, 2),
      envelope([record2, record3], 4, 2),
      envelope([], 4, 2),
    ]);

    const submissions = await fetchSubmissions(851600, {
      baseUrl: "https://www.luogu.com.cn",
    });

    expect(submissions.map((submission) => submission.submitId)).toStrictEqual([
      record1.id,
      record2.id,
      record3.id,
    ]);
  });

  it("stops when an out-of-range page repeats the previous page", async () => {
    const fetchMock = mockPagedFetch([
      envelope([record1, record2], 4, 2),
      envelope([record1, record2], 4, 2),
    ]);

    const submissions = await fetchSubmissions(851600, {
      baseUrl: "https://www.luogu.com.cn",
    });

    expect(submissions).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects a page holding more rows than perPage", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      mockJsonResponse(envelope([record1, record2, record3], 3, 2)),
    );

    await expect(
      fetchSubmissions(851600, {
        baseUrl: "https://www.luogu.com.cn",
      }),
    ).rejects.toThrow("第 1 页返回 3 条，超过 perPage 2");
  });

  it("rejects a perPage change between pages", async () => {
    mockPagedFetch([
      envelope([record1, record2], 4, 2),
      envelope([record3, record4], 4, 3),
    ]);

    await expect(
      fetchSubmissions(851600, {
        baseUrl: "https://www.luogu.com.cn",
      }),
    ).rejects.toThrow("分页期间 perPage 发生变化");
  });
});

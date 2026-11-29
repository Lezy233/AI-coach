// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { QOJ_PAGE_SIZE } from "./contract";
import { fetchQojSubmissions } from "./fetch";

function row(submitId: number): string {
  return [
    "<tr>",
    `<td><a href="/submission/${submitId}">#${submitId}</a></td>`,
    `<td><a href="/contest/1/problem/${submitId}">#${submitId}. Problem</a></td>`,
    "<td><a class=\"uoj-username\">u</a></td>",
    '<td><a class="uoj-score" data-full="100" data-score="100">AC ✓</a></td>',
    "<td>1ms</td><td>1kb</td><td>C++20</td><td>1kb</td>",
    '<td><time datetime="2024-11-07T11:25:13+08:00">x</time></td>',
    "</tr>",
  ].join("");
}

function page(ids: number[]): string {
  return `<!doctype html><html><body><table><tbody>${ids.map(row).join("")}</tbody></table></body></html>`;
}

function htmlResponse(html: string): Response {
  return { ok: true, status: 200, text: async () => html } as unknown as Response;
}

function mockFetch(pages: string[]) {
  const calls: string[] = [];

  const impl = vi.fn(async (input: RequestInfo | URL) => {
    calls.push(String(input));
    const index = Math.min(calls.length - 1, pages.length - 1);
    return htmlResponse(pages[index]);
  });

  return { impl: impl as unknown as typeof fetch, calls };
}

const fast = { minIntervalMs: 0, baseUrl: "https://qoj.ac" } as const;

describe("fetchQojSubmissions", () => {
  it("按 10 条/页翻页直到短页", async () => {
    const firstPage = Array.from({ length: QOJ_PAGE_SIZE }, (_, index) => 100 - index);
    const mock = mockFetch([page(firstPage), page([90, 89, 88])]);

    const result = await fetchQojSubmissions("Lezy233", { ...fast, fetchImpl: mock.impl });

    expect(result).toHaveLength(QOJ_PAGE_SIZE + 3);
    expect(mock.calls).toHaveLength(2);
    expect(mock.calls[0]).toContain("submitter=Lezy233");
    expect(mock.calls[0]).toContain("page=1");
    expect(mock.calls[1]).toContain("page=2");
  });

  it("页码越界被钳制到末页时立即停止，不重复计入", async () => {
    // 恰好满页 ⇒ 只看"短页"无法终止，必须靠首条 id 相同来识别钳制
    const fullPage = Array.from({ length: QOJ_PAGE_SIZE }, (_, index) => 50 - index);
    const mock = mockFetch([page(fullPage), page(fullPage), page(fullPage)]);

    const result = await fetchQojSubmissions("Lezy233", { ...fast, fetchImpl: mock.impl });

    expect(result).toHaveLength(QOJ_PAGE_SIZE);
    expect(mock.calls).toHaveLength(2);
    expect(new Set(result.map((s) => s.submitId)).size).toBe(QOJ_PAGE_SIZE);
  });

  it("首页为空时返回空数组而不是报错", async () => {
    const mock = mockFetch([page([])]);

    const result = await fetchQojSubmissions("nobody", { ...fast, fetchImpl: mock.impl });

    expect(result).toStrictEqual([]);
    expect(mock.calls).toHaveLength(1);
  });

  it("reports progress per page", async () => {
    const firstPage = Array.from({ length: QOJ_PAGE_SIZE }, (_, index) => 100 - index);
    const mock = mockFetch([page(firstPage), page([90])]);
    const progress: number[] = [];

    await fetchQojSubmissions("Lezy233", {
      ...fast,
      fetchImpl: mock.impl,
      onProgress: ({ fetched, page: current }) => progress.push(fetched + current),
    });

    expect(progress).toHaveLength(2);
  });

  it("rejects an empty handle before sending a request", async () => {
    const mock = mockFetch([page([])]);

    await expect(
      fetchQojSubmissions("   ", { ...fast, fetchImpl: mock.impl }),
    ).rejects.toThrow(/请先填写 QOJ 用户名/);
    expect(mock.calls).toHaveLength(0);
  });
});

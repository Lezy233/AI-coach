// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { NOWCODER_PAGE_SIZE } from "./contract";
import { fetchNowCoderSubmissions } from "./fetch";

const HEADER = [
  "<tr>",
  "<th>运行ID</th><th>题目</th><th>运行结果</th><th>得分</th>",
  "<th>运行时间(ms)</th><th>使用内存(KB)</th><th>代码长度</th>",
  "<th>使用语言</th><th>提交时间</th>",
  "</tr>",
].join("");

function row(submitId: number): string {
  return [
    "<tr>",
    `<td><a href="/acm/contest/view-submission?submissionId=${submitId}">${submitId}</a></td>`,
    `<td><a href="/acm/problem/285347">三角谜题</a></td>`,
    '<td><a class="font-green">答案正确</a></td>',
    "<td>100</td><td>1</td><td>1</td><td>900</td><td>C++</td>",
    "<td>2024-12-13 02:34:59</td>",
    "</tr>",
  ].join("");
}

function page(ids: number[], total: number): string {
  return [
    "<!doctype html><html><body>",
    `<div>共 ${total} 次提交</div>`,
    `<table><thead>${HEADER}</thead><tbody>${ids.map(row).join("")}</tbody></table>`,
    "</body></html>",
  ].join("");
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

const fast = { minIntervalMs: 0, baseUrl: "https://ac.nowcoder.com" } as const;

function ids(count: number, from: number): number[] {
  return Array.from({ length: count }, (_, index) => from - index);
}

describe("fetchNowCoderSubmissions", () => {
  it("按 200 条/页翻页，并遵守页面声明的总数", async () => {
    const mock = mockFetch([
      page(ids(NOWCODER_PAGE_SIZE, 500), 250),
      page(ids(50, 300), 250),
    ]);

    const result = await fetchNowCoderSubmissions("62116790", { ...fast, fetchImpl: mock.impl });

    expect(result).toHaveLength(250);
    expect(mock.calls).toHaveLength(2);
    expect(mock.calls[0]).toContain("/acm/contest/profile/62116790/practice-coding");
    expect(mock.calls[0]).toContain(`pageSize=${String(NOWCODER_PAGE_SIZE)}`);
    expect(mock.calls[1]).toContain("page=2");
  });

  it("总数为整页倍数时靠总数收尾，不多请求一页", async () => {
    const mock = mockFetch([
      page(ids(NOWCODER_PAGE_SIZE, 400), NOWCODER_PAGE_SIZE),
      page(ids(NOWCODER_PAGE_SIZE, 200), NOWCODER_PAGE_SIZE),
    ]);

    const result = await fetchNowCoderSubmissions("62116790", { ...fast, fetchImpl: mock.impl });

    expect(result).toHaveLength(NOWCODER_PAGE_SIZE);
    expect(mock.calls).toHaveLength(1);
  });

  it("页码越界钳制时立即停止", async () => {
    // 总数未知（页面文本里没有"次提交"）且首页满页 ⇒ 只能靠首行 id 识别钳制
    const fullPage = ids(NOWCODER_PAGE_SIZE, 300);
    const clampHtml = (list: number[]) =>
      `<!doctype html><html><body><table><thead>${HEADER}</thead><tbody>${list
        .map(row)
        .join("")}</tbody></table></body></html>`;
    const mock = mockFetch([clampHtml(fullPage), clampHtml(fullPage)]);

    const result = await fetchNowCoderSubmissions("62116790", { ...fast, fetchImpl: mock.impl });

    expect(result).toHaveLength(NOWCODER_PAGE_SIZE);
    expect(mock.calls).toHaveLength(2);
    expect(new Set(result.map((s) => s.submitId)).size).toBe(NOWCODER_PAGE_SIZE);
  });

  it("0 次提交时直接返回空数组", async () => {
    const mock = mockFetch([page([], 0)]);

    const result = await fetchNowCoderSubmissions("62116790", { ...fast, fetchImpl: mock.impl });

    expect(result).toStrictEqual([]);
    expect(mock.calls).toHaveLength(1);
  });

  it("uid 非数字时在发请求前就报错", async () => {
    const mock = mockFetch([page([], 0)]);

    await expect(
      fetchNowCoderSubmissions("青春猪头", { ...fast, fetchImpl: mock.impl }),
    ).rejects.toThrow(/纯数字/);
    expect(mock.calls).toHaveLength(0);
  });

  it("页面结构异常时抛出可诊断的错误", async () => {
    const mock = mockFetch([
      "<!doctype html><html><body><div>共 10 次提交</div><table><thead><tr><th>其它</th></tr></thead></table></body></html>",
    ]);

    await expect(
      fetchNowCoderSubmissions("62116790", { ...fast, fetchImpl: mock.impl }),
    ).rejects.toThrow(/表头/);
  });
});

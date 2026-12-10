// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import nowcoderHtml from "../../test/fixtures/nowcoder-practice.html?raw";
import { parseHtmlDocument } from "../dom";
import {
  parseNowCoderSubmissions,
  parseNowCoderTime,
  readNowCoderTotal,
} from "./parse";

describe("parseNowCoderSubmissions", () => {
  const document = parseHtmlDocument(nowcoderHtml);
  const submissions = parseNowCoderSubmissions(document);

  it("从页面文本取总提交数", () => {
    expect(readNowCoderTotal(document)).toBe(362);
  });

  it("按九列契约提取全部字段", () => {
    expect(submissions).toHaveLength(4);

    expect(submissions[0]).toStrictEqual({
      platform: "NowCoder",
      submitId: 74157179,
      // "2024-12-13 02:34:59" 无时区，按 UTC+8 解释
      submitTime: new Date("2024-12-12T18:34:59.000Z"),
      submitStatus: "AC",
      submitScore: 100,
      submitContest: null,
      problem: {
        platform: "NowCoder",
        id: "285347",
        name: "三角谜题",
        difficulty: null,
        tags: [],
      },
      // 九列表头的后四列：运行时间(ms) / 使用内存(KB) / 代码长度 / 使用语言
      metrics: {
        language: "C++",
        timeMs: 487,
        memoryKb: 6552,
        codeLength: 1838,
      },
    });
  });

  it("编译错误的耗时与内存是 0 而不是 null", () => {
    // 契约注明 CE/RE 的耗时可能为 0——那是真实的 0，不能当成缺失
    expect(submissions[2].metrics.timeMs).toBe(0);
    expect(submissions[2].metrics.memoryKb).toBe(0);
  });

  it("得分可为小数", () => {
    expect(submissions[1].submitStatus).toBe("WA");
    expect(submissions[1].submitScore).toBe(52.38);
  });

  it("编译错误的得分为 0 而不是 null", () => {
    expect(submissions[2].submitStatus).toBe("CE");
    expect(submissions[2].submitScore).toBe(0);
  });

  it("未知中文结果回落 UKE 而不是静默丢弃", () => {
    expect(submissions[3].submitStatus).toBe("UKE");
  });

  it("submitId 优先取 href 里的 submissionId 参数", () => {
    expect(submissions.map((s) => s.submitId)).toStrictEqual([
      74157179, 74157002, 74156999, 74156000,
    ]);
  });
});

describe("parseNowCoderTime", () => {
  it("把无时区文本按 UTC+8 解析", () => {
    const date = parseNowCoderTime("2024-12-13 02:34:59");

    expect(date?.toISOString()).toBe("2024-12-12T18:34:59.000Z");
  });

  it("无法解析时返回 null", () => {
    expect(parseNowCoderTime("2024/12/13 02:34")).toBeNull();
    expect(parseNowCoderTime("")).toBeNull();
  });
});

describe("表头校验", () => {
  it("表头失配时报错而不是返回空数组", () => {
    const broken = parseHtmlDocument(
      "<html><body><table><thead><tr><th>别的表</th></tr></thead></table></body></html>",
    );

    expect(() => parseNowCoderSubmissions(broken)).toThrow(/表头/);
  });
});

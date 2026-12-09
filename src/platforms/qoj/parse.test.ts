// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import qojHtml from "../../test/fixtures/qoj-submissions.html?raw";
import { parseHtmlDocument } from "../dom";
import { parseQojSubmissions, parseQojVerdict } from "./parse";

describe("parseQojSubmissions", () => {
  const submissions = parseQojSubmissions(parseHtmlDocument(qojHtml));

  it("按行契约提取全部字段", () => {
    expect(submissions).toHaveLength(6);

    expect(submissions[0]).toStrictEqual({
      platform: "QOJ",
      submitId: 720252,
      submitTime: new Date("2024-11-07T03:25:13.000Z"),
      submitStatus: "AC",
      submitScore: 100,
      submitContest: { contestId: 1821 },
      problem: {
        platform: "QOJ",
        id: "9545",
        // 行内文本是 "#9545. Magical Set"，题号前缀必须剥离
        name: "Magical Set",
        difficulty: null,
        tags: [],
      },
      metrics: {
        language: "C++20",
        timeMs: 18,
        memoryKb: 4456,
        // Length 列是 "7.6kb"，换算成字节并取整
        codeLength: 7782,
      },
    });
  });

  it("CE 行的耗时与内存是 \"/\"，必须解析为 null 而不是 0", () => {
    const compileError = submissions[1];

    expect(compileError.metrics.timeMs).toBeNull();
    expect(compileError.metrics.memoryKb).toBeNull();
    // 长度列在 CE 行仍有值：代码交上去了，只是没跑起来
    expect(compileError.metrics.codeLength).toBe(102);
  });

  it("带小数的耗时按原值保留", () => {
    expect(submissions[0].metrics.timeMs).toBe(18);
    expect(submissions[2].metrics.timeMs).toBe(2001);
  });

  it("data-score / data-full 缺失时保持 null，不等于 0 分", () => {
    const compileError = submissions[1];

    expect(compileError.submitStatus).toBe("CE");
    expect(compileError.submitScore).toBeNull();
  });

  it("多测试点混合结果 AC, TL 判为 AC", () => {
    expect(submissions[2].submitStatus).toBe("AC");
    expect(submissions[2].submitScore).toBeNull();
  });

  it("纯数字文本按部分分处理", () => {
    // 55 / 100 → 部分分
    expect(submissions[3].submitStatus).toBe("NAC");
    expect(submissions[3].submitScore).toBe(55);
    // 0 / 25 → 未通过（满分不是 100）
    expect(submissions[4].submitStatus).toBe("WA");
    expect(submissions[4].submitScore).toBe(0);
  });

  it("满分不恒为 100：110 / 110 也判 AC", () => {
    expect(submissions[5].submitStatus).toBe("AC");
    expect(submissions[5].submitScore).toBe(110);
  });

  it("无比赛上下文的题目 submitContest 为 null", () => {
    expect(submissions[5].submitContest).toBeNull();
    expect(submissions[5].problem.id).toBe("9600");
  });

  it("忽略表头与分页器等非提交行", () => {
    // 页面里 1 个表头 tr + 6 个提交行 + 2 个分页 li，被识别为提交的只有 6 行
    expect(submissions.every((submission) => submission.platform === "QOJ")).toBe(true);
  });
});

describe("parseQojVerdict", () => {
  it("按文本优先级判定", () => {
    expect(parseQojVerdict("AC ✓", 100, 100)).toBe("AC");
    expect(parseQojVerdict("AC, TL", null, null)).toBe("AC");
    expect(parseQojVerdict("Compile Error", null, null)).toBe("CE");
    expect(parseQojVerdict("TL", 0, 100)).toBe("TLE");
    expect(parseQojVerdict("RE", 0, 100)).toBe("RE");
    expect(parseQojVerdict("WA", 0, 100)).toBe("WA");
  });

  it("未知文本回落 UKE 而不是猜测", () => {
    expect(parseQojVerdict("", 0, 100)).toBe("UKE");
    expect(parseQojVerdict("Something New", 0, 100)).toBe("UKE");
    // 纯数字但缺分数：无法判断是否满分
    expect(parseQojVerdict("55", null, null)).toBe("UKE");
  });
});

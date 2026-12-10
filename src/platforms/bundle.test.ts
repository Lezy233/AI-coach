import { describe, expect, it } from "vitest";
import { EMPTY_SUBMISSION_METRICS } from "../domain/submission";
import luogu10086 from "../test/fixtures/luogu-10086.json";
import luogu10087 from "../test/fixtures/luogu-10087.json";
import luogu10088 from "../test/fixtures/luogu-10088.json";
import {
  parseImportedSubmissions,
  parseImportedSubmissionsJson,
} from "./bundle";

describe("parseImportedSubmissions", () => {
  it("解析浏览器拓展导出的完整 JSON", () => {
    const submissions = parseImportedSubmissions(luogu10086);

    expect(submissions).toHaveLength(luogu10086.submissions.length);
    expect(submissions[0]).toStrictEqual({
      platform: "Luogu",
      submitId: 246901955,
      submitTime: new Date("2025-11-12T13:39:38.000Z"),
      submitStatus: "NAC",
      submitScore: 70,
      submitContest: null,
      problem: {
        platform: "Luogu",
        id: "T684526",
        name: "T684526",
        difficulty: null,
        tags: [],
      },
      // 旧版导出包没有 metrics：缺失归一为四个 null，而不是整包拒绝
      metrics: EMPTY_SUBMISSION_METRICS,
    });
    expect(submissions.at(-1)).toStrictEqual({
      platform: "Luogu",
      submitId: 183860401,
      submitTime: new Date("2024-10-21T13:02:53.000Z"),
      submitStatus: "NAC",
      submitScore: 80,
      submitContest: null,
      problem: {
        platform: "Luogu",
        id: "P1121",
        name: "P1121",
        difficulty: null,
        tags: [],
      },
      // 旧版导出包没有 metrics：缺失归一为四个 null，而不是整包拒绝
      metrics: EMPTY_SUBMISSION_METRICS,
    });
    expect(submissions.every(({ submitTime }) => submitTime instanceof Date))
      .toBe(true);
  });

  it("兼容旧版洛谷信封的顶层 uid", () => {
    // 夹具就是旧格式：source + uid，没有 handle
    expect(luogu10086).toHaveProperty("uid");
    expect(parseImportedSubmissions(luogu10086)).toHaveLength(40);
  });

  it("解析 QOJ 与牛客的信封", () => {
    const qoj = parseImportedSubmissions({
      source: "qoj",
      handle: "Lezy233",
      exportedAt: "2026-11-30T00:00:00.000Z",
      submissions: [
        {
          platform: "QOJ",
          submitId: 720252,
          submitTime: "2024-11-07T03:25:13.000Z",
          submitStatus: "AC",
          submitScore: 100,
          submitContest: { contestId: 1821 },
          problem: { platform: "QOJ", id: "9545", name: "Magical Set", difficulty: null },
        },
      ],
    });

    expect(qoj[0].platform).toBe("QOJ");

    const nowcoder = parseImportedSubmissions({
      source: "nowcoder",
      handle: "62116790",
      exportedAt: "2026-11-30T00:00:00.000Z",
      submissions: [
        {
          platform: "NowCoder",
          submitId: 74157179,
          submitTime: "2024-12-12T18:34:59.000Z",
          submitStatus: "AC",
          submitScore: 100,
          submitContest: null,
          problem: { platform: "NowCoder", id: "285347", name: "三角谜题", difficulty: null },
        },
      ],
    });

    expect(nowcoder[0].problem.name).toBe("三角谜题");
  });

  it("拒绝 source 与记录 platform 不匹配的信封", () => {
    expect(() => parseImportedSubmissions({
      ...luogu10086,
      // 换 source 但不换记录里的 platform：必须整包拒绝，避免把洛谷数据标成 QOJ
      source: "qoj",
      handle: "851600",
    })).toThrow(/字段不符合预期/);
  });

  it("旧版 uid 兜底只对洛谷生效", () => {
    expect(() => parseImportedSubmissions({
      ...luogu10086,
      source: "qoj",
    })).toThrow(/handle 必须是非空字符串/);
  });

  it("也可以直接解析 JSON 文本", () => {
    expect(parseImportedSubmissionsJson(JSON.stringify(luogu10086)))
      .toStrictEqual(parseImportedSubmissions(luogu10086));
  });

  it("拒绝缺少 problem 字段的导出记录", () => {
    expect(() => parseImportedSubmissions(luogu10087))
      .toThrow(/字段不符合预期/);
  });

  it("拒绝时间格式非法的导出记录", () => {
    expect(() => parseImportedSubmissions(luogu10088))
      .toThrow(/字段不符合预期/);
  });

  it("拒绝旧版扁平 problem 字段", () => {
    expect(() => parseImportedSubmissions({
      ...luogu10086,
      submissions: [
        {
          platform: "Luogu",
          submitId: 246901955,
          submitTime: "2025-11-12T13:39:38.000Z",
          submitStatus: "NAC",
          submitScore: 70,
          submitContest: null,
          problemId: "T684526",
          problemName: "T684526",
          problemDifficulty: null,
        },
      ],
    })).toThrow(/字段不符合预期/);
  });

  it("拒绝 platform 大小写不规范的导出记录", () => {
    expect(() => parseImportedSubmissions({
      ...luogu10086,
      submissions: [{ ...luogu10086.submissions[0], platform: "luogu" }],
    })).toThrow(/字段不符合预期/);
  });

  it("题目缺 tags 字段时归一为空数组", () => {
    const submissions = parseImportedSubmissions(luogu10086);

    expect(submissions.every(({ problem }) => Array.isArray(problem.tags))).toBe(true);
    expect(submissions[0].problem.tags).toStrictEqual([]);
  });

  it("保留导出文件里的 tags", () => {
    const submissions = parseImportedSubmissions({
      ...luogu10086,
      submissions: [
        {
          ...luogu10086.submissions[0],
          problem: { ...luogu10086.submissions[0].problem, tags: ["greedy", "math"] },
        },
      ],
    });

    expect(submissions[0].problem.tags).toStrictEqual(["greedy", "math"]);
  });

  it("拒绝 tags 不是非空字符串数组的记录", () => {
    expect(() => parseImportedSubmissions({
      ...luogu10086,
      submissions: [
        {
          ...luogu10086.submissions[0],
          problem: { ...luogu10086.submissions[0].problem, tags: ["greedy", 42] },
        },
      ],
    })).toThrow(/字段不符合预期/);
  });

  it("拒绝未知的 source", () => {
    expect(() => parseImportedSubmissions({
      ...luogu10086,
      source: "Luogu",
    })).toThrow(/source 必须是/);
  });

  it("拒绝 submissions 不是数组的信封", () => {
    expect(() => parseImportedSubmissions({
      ...luogu10086,
      submissions: {},
    })).toThrow("导入文件的 submissions 必须是数组");
  });

  it("拒绝非法 JSON 文本", () => {
    expect(() => parseImportedSubmissionsJson("{"))
      .toThrow("导入文件不是有效的 JSON");
  });
});

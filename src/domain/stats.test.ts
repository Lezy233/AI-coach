import { describe, expect, it } from "vitest";
import type { Submission } from "./submission";
import { computeStats } from "./stats";

function makeSubmission(overrides: Partial<Submission>): Submission {
  return {
    platform: "Luogu",
    submitId: 1,
    submitTime: new Date("2025-01-01T00:00:00.000Z"),
    submitStatus: "WA",
    submitScore: null,
    submitContest: null,
    problem: {
      platform: "Luogu",
      id: "P1",
      name: "测试题目",
      difficulty: null,
      tags: [],
    },
    ...overrides,
  };
}

function formatLocalDate(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

describe("computeStats", () => {
  it("本地午夜两侧的记录归入不同日期", () => {
    const localMidnight = new Date(2025, 0, 15);
    const beforeMidnight = new Date(localMidnight.getTime() - 60_000);
    const afterMidnight = new Date(localMidnight.getTime() + 60_000);

    const submissions = [
      makeSubmission({ submitId: 1, submitTime: beforeMidnight }),
      makeSubmission({ submitId: 2, submitStatus: "AC", submitTime: afterMidnight }),
    ];

    expect(computeStats(submissions).byDay).toStrictEqual({
      [formatLocalDate(beforeMidnight)]: 1,
      [formatLocalDate(afterMidnight)]: 1,
    });
  });

  it("空提交记录返回全零统计", () => {
    expect(computeStats([])).toStrictEqual({
      total: 0,
      accepted: 0,
      acceptedRate: 0,
      byVerdict: {
        CE: 0,
        OLE: 0,
        MLE: 0,
        TLE: 0,
        WA: 0,
        RE: 0,
        UKE: 0,
        AC: 0,
        NAC: 0,
      },
      byDay: {},
      acceptedByDifficulty: [],
      acceptedByTag: [],
    });
  });

  it("统计总数、AC 数、通过率和各判定次数", () => {
    const submissions = [
      makeSubmission({ submitId: 1, submitStatus: "AC" }),
      makeSubmission({ submitId: 2, submitStatus: "AC" }),
      makeSubmission({ submitId: 3, submitStatus: "NAC" }),
      makeSubmission({ submitId: 4, submitStatus: "WA" }),
      makeSubmission({ submitId: 5, submitStatus: "CE" }),
    ];

    expect(computeStats(submissions)).toStrictEqual({
      total: 5,
      accepted: 2,
      acceptedRate: 0.4,
      byVerdict: {
        CE: 1,
        OLE: 0,
        MLE: 0,
        TLE: 0,
        WA: 1,
        RE: 0,
        UKE: 0,
        AC: 2,
        NAC: 1,
      },
      byDay: {
        "2025-01-01": 5,
      },
      acceptedByDifficulty: [],
      acceptedByTag: [],
    });
  });

  it("按题目去重统计 AC 难度分布，并按平台分开", () => {
    const submissions = [
      makeSubmission({
        submitId: 1,
        submitStatus: "AC",
        problem: { platform: "Luogu", id: "P1001", name: "A", difficulty: 1, tags: [] },
      }),
      makeSubmission({
        submitId: 2,
        submitStatus: "AC",
        problem: { platform: "Luogu", id: "P1001", name: "A", difficulty: 1, tags: [] },
      }),
      makeSubmission({
        submitId: 3,
        submitStatus: "AC",
        problem: { platform: "Luogu", id: "P1002", name: "B", difficulty: 3, tags: [] },
      }),
      makeSubmission({
        submitId: 4,
        submitStatus: "AC",
        problem: { platform: "Codeforces", id: "1A", name: "C", difficulty: 1400, tags: [] },
      }),
      makeSubmission({
        submitId: 5,
        submitStatus: "WA",
        problem: { platform: "Luogu", id: "P1003", name: "D", difficulty: 5, tags: [] },
      }),
    ];

    expect(computeStats(submissions).acceptedByDifficulty).toStrictEqual([
      { platform: "Codeforces", byDifficulty: { "1400": 1 } },
      { platform: "Luogu", byDifficulty: { "1": 1, "3": 1 } },
    ]);
  });

  it("难度为 null 的 AC 题不进入难度分布", () => {
    const submissions = [
      makeSubmission({
        submitId: 1,
        submitStatus: "AC",
        problem: { platform: "QOJ", id: "100", name: "X", difficulty: null, tags: [] },
      }),
    ];

    expect(computeStats(submissions).acceptedByDifficulty).toStrictEqual([]);
  });

  it("按本地日期分组提交数", () => {
    const submissions = [
      makeSubmission({
        submitId: 1,
        submitTime: new Date(2025, 10, 13, 8, 0),
      }),
      makeSubmission({
        submitId: 2,
        submitStatus: "AC",
        submitTime: new Date(2025, 10, 13, 9, 0),
      }),
      makeSubmission({
        submitId: 3,
        submitStatus: "NAC",
        submitTime: new Date(2025, 10, 13, 10, 0),
      }),
    ];

    expect(computeStats(submissions).byDay).toStrictEqual({
      "2025-11-13": 3,
    });
  });

  it("标签分布按题目去重、按平台分组，没有标签的平台不出现", () => {
    const submissions = [
      // 同一道题 AC 两次只算一次；一题多标签分别计入
      makeSubmission({
        submitId: 1,
        submitStatus: "AC",
        problem: { platform: "Codeforces", id: "1A", name: "A", difficulty: 800, tags: ["greedy", "math"] },
      }),
      makeSubmission({
        submitId: 2,
        submitStatus: "AC",
        problem: { platform: "Codeforces", id: "1A", name: "A", difficulty: 800, tags: ["greedy", "math"] },
      }),
      makeSubmission({
        submitId: 3,
        submitStatus: "AC",
        problem: { platform: "Codeforces", id: "2B", name: "B", difficulty: 1200, tags: ["greedy"] },
      }),
      // 未 AC 的题不进标签分布
      makeSubmission({
        submitId: 4,
        submitStatus: "WA",
        problem: { platform: "Codeforces", id: "3C", name: "C", difficulty: 1600, tags: ["dp"] },
      }),
      // 难度缺失不影响标签统计
      makeSubmission({
        submitId: 5,
        submitStatus: "AC",
        problem: { platform: "Codeforces", id: "4D", name: "D", difficulty: null, tags: ["dp"] },
      }),
      // 洛谷没有平台标签，整个平台不出现在结果里
      makeSubmission({
        submitId: 6,
        submitStatus: "AC",
        problem: { platform: "Luogu", id: "P1001", name: "E", difficulty: 2, tags: [] },
      }),
    ];

    expect(computeStats(submissions).acceptedByTag).toStrictEqual([
      { platform: "Codeforces", byTag: { greedy: 2, math: 1, dp: 1 } },
    ]);
  });

  it("标签分布按次数降序，同次数按标签字典序", () => {
    const submissions = [
      makeSubmission({
        submitId: 1,
        submitStatus: "AC",
        problem: { platform: "Codeforces", id: "1A", name: "A", difficulty: 800, tags: ["b", "c"] },
      }),
      makeSubmission({
        submitId: 2,
        submitStatus: "AC",
        problem: { platform: "Codeforces", id: "2B", name: "B", difficulty: 800, tags: ["a"] },
      }),
    ];

    expect(Object.keys(computeStats(submissions).acceptedByTag[0].byTag)).toStrictEqual(["a", "b", "c"]);
  });

  it("不把部分通过的 NAC 计入通过数", () => {
    const submissions = [
      makeSubmission({ submitId: 1, submitStatus: "AC" }),
      makeSubmission({ submitId: 2, submitStatus: "NAC" }),
    ];

    expect(computeStats(submissions)).toMatchObject({
      total: 2,
      accepted: 1,
      acceptedRate: 0.5,
    });
  });
});
import { describe, expect, it } from "vitest";
import { computeCodeHabitStats } from "./code-habit";
import { EMPTY_SUBMISSION_METRICS, type Submission } from "./submission";

function makeSubmission(overrides: Partial<Submission>): Submission {
  return {
    platform: "Luogu",
    submitId: 1,
    submitTime: new Date("2025-01-01T00:00:00.000Z"),
    submitStatus: "AC",
    submitScore: 100,
    submitContest: null,
    problem: {
      platform: "Luogu",
      id: "P1",
      name: "测试题目",
      difficulty: null,
      tags: [],
    },
    metrics: EMPTY_SUBMISSION_METRICS,
    ...overrides,
  };
}

function metrics(overrides: Partial<Submission["metrics"]>): Submission["metrics"] {
  return { ...EMPTY_SUBMISSION_METRICS, ...overrides };
}

describe("computeCodeHabitStats", () => {
  it("空提交记录返回空统计", () => {
    expect(computeCodeHabitStats([])).toStrictEqual({
      byPlatform: [],
      platformsWithoutMetrics: [],
    });
  });

  it("语言按提交计数，保留同一道题换语言重交的信号", () => {
    const stats = computeCodeHabitStats([
      makeSubmission({ submitId: 1, metrics: metrics({ language: "C++20" }) }),
      makeSubmission({ submitId: 2, metrics: metrics({ language: "PyPy 3" }) }),
      makeSubmission({ submitId: 3, metrics: metrics({ language: "C++20" }) }),
    ]);

    expect(stats.byPlatform).toStrictEqual([
      {
        platform: "Luogu",
        submissions: 3,
        withLanguage: 3,
        // 次数降序、同次数按名称升序
        byLanguage: { "C++20": 2, "PyPy 3": 1 },
        codeLength: null,
      },
    ]);
  });

  it("代码长度按题目去重，每题只取最后一次 AC", () => {
    const stats = computeCodeHabitStats([
      // 同一道题的调试版本与最终版本：只应保留最后一次 AC 的长度
      makeSubmission({
        submitId: 1,
        submitTime: new Date("2025-01-01T00:00:00.000Z"),
        metrics: metrics({ codeLength: 900 }),
      }),
      makeSubmission({
        submitId: 2,
        submitTime: new Date("2025-01-02T00:00:00.000Z"),
        metrics: metrics({ codeLength: 1300 }),
      }),
      makeSubmission({
        submitId: 3,
        problem: { platform: "Luogu", id: "P2", name: "另一题", difficulty: null, tags: [] },
        metrics: metrics({ codeLength: 500 }),
      }),
    ]);

    expect(stats.byPlatform[0].codeLength).toStrictEqual({
      sample: 2,
      // [500, 1300] 的最近秩分位：p25 → 500，median → 500，p75 → 1300
      median: 500,
      p25: 500,
      p75: 1300,
    });
  });

  it("非 AC 提交不参与代码长度统计", () => {
    const stats = computeCodeHabitStats([
      makeSubmission({
        submitId: 1,
        submitStatus: "WA",
        metrics: metrics({ language: "C++20", codeLength: 400 }),
      }),
      makeSubmission({
        submitId: 2,
        submitStatus: "TLE",
        metrics: metrics({ language: "C++20", codeLength: 800 }),
      }),
    ]);

    expect(stats.byPlatform[0].codeLength).toBeNull();
    // 语言覆盖仍在：该平台保留在 byPlatform 里，只是没有长度样本
    expect(stats.byPlatform[0].submissions).toBe(2);
    expect(stats.byPlatform[0].withLanguage).toBe(2);
    expect(stats.platformsWithoutMetrics).toStrictEqual([]);
  });

  it("分位数返回真实出现过的值，不做线性插值", () => {
    const lengths = [100, 200, 300, 400];
    const stats = computeCodeHabitStats(
      lengths.map((length, index) =>
        makeSubmission({
          submitId: index + 1,
          problem: {
            platform: "Luogu",
            id: `P${String(index)}`,
            name: `题 ${String(index)}`,
            difficulty: null,
            tags: [],
          },
          metrics: metrics({ codeLength: length }),
        }),
      ),
    );

    const summary = stats.byPlatform[0].codeLength;

    expect(summary).not.toBeNull();
    // 4 个值时 p25 / median / p75 分别是第 1 / 2 / 3 个，都是观测值
    expect([summary?.p25, summary?.median, summary?.p75]).toStrictEqual([100, 200, 300]);
    expect(lengths).toContain(summary?.median);
  });

  it("完全没有执行特征的平台单独列出，不混进 byPlatform", () => {
    const stats = computeCodeHabitStats([
      makeSubmission({ submitId: 1, metrics: metrics({ language: "C++20" }) }),
      makeSubmission({
        submitId: 2,
        platform: "QOJ",
        problem: { platform: "QOJ", id: "9545", name: "Magical Set", difficulty: null, tags: [] },
      }),
    ]);

    expect(stats.byPlatform.map((entry) => entry.platform)).toStrictEqual(["Luogu"]);
    expect(stats.platformsWithoutMetrics).toStrictEqual(["QOJ"]);
  });

  it("按平台分开统计，byPlatform 按平台名升序", () => {
    const stats = computeCodeHabitStats([
      makeSubmission({
        submitId: 1,
        platform: "Codeforces",
        problem: { platform: "Codeforces", id: "1A", name: "A", difficulty: 800, tags: [] },
        metrics: metrics({ language: "C++23 (GCC 14-64, msys2)", codeLength: 300 }),
      }),
      makeSubmission({
        submitId: 2,
        platform: "AtCoder",
        problem: { platform: "AtCoder", id: "abc300_a", name: "A", difficulty: null, tags: [] },
        metrics: metrics({ language: "C++ 20 (gcc 12.2)", codeLength: 700 }),
      }),
    ]);

    expect(stats.byPlatform.map((entry) => entry.platform)).toStrictEqual([
      "AtCoder",
      "Codeforces",
    ]);
    expect(stats.byPlatform[0].codeLength?.median).toBe(700);
    expect(stats.byPlatform[1].codeLength?.median).toBe(300);
  });

  it("耗时与内存不进入统计：跨题不可比，注入只会诱导臆测", () => {
    const stats = computeCodeHabitStats([
      makeSubmission({
        submitId: 1,
        metrics: metrics({ timeMs: 18, memoryKb: 4456 }),
      }),
    ]);

    // 既没有语言也没有代码长度 → 该平台落入「无执行特征」
    expect(stats.byPlatform).toStrictEqual([]);
    expect(stats.platformsWithoutMetrics).toStrictEqual(["Luogu"]);
  });
});

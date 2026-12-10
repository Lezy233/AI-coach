import { EMPTY_SUBMISSION_METRICS } from '../domain/submission';
import { describe, expect, it } from "vitest";
import {
  BACKUP_SCHEMA_VERSION,
  parseBackup,
  parseBackupJson,
  serializeBackup,
  type BackupPayload,
} from "./backup-format";

const exportedAt = new Date("2026-12-01T00:19:31.000Z");

const payload: BackupPayload = {
  profile: {
    displayName: "猫娘",
    level: "competitive",
    goal: "xcpc",
    focus: "图论与数据结构",
    shortTermGoal: "稳定过 CF Div.2 D",
    longTermGoal: "XCPC 银牌",
    weeklyProblems: 40,
    notes: "图论偏弱",
    updatedAt: new Date("2026-11-20T10:00:00.000Z"),
  },
  // 备份包天然跨平台混合，这是它与扩展信封最大的区别
  submissions: [
    {
      platform: "Luogu",
      submitId: 246901955,
      submitTime: new Date("2025-11-12T13:39:38.000Z"),
      submitStatus: "NAC",
      submitScore: 70,
      submitContest: null,
      metrics: EMPTY_SUBMISSION_METRICS,
      problem: {
        platform: "Luogu",
        id: "T684526",
        name: "伊波恩·弗塔根的抄本",
        difficulty: 3,
        tags: [],
      },
    },
    {
      platform: "Codeforces",
      submitId: 29120001,
      submitTime: new Date("2025-12-01T09:00:00.000Z"),
      submitStatus: "AC",
      submitScore: null,
      submitContest: { contestId: 1900, index: "D" },
      metrics: EMPTY_SUBMISSION_METRICS,
      problem: {
        platform: "Codeforces",
        id: "1900D",
        name: "Small GCD",
        difficulty: 1800,
        tags: [],
      },
    },
  ],
  analysisHistory: [
    {
      summary: "近期以中档题为主，通过率尚可。",
      suggestions: [
        {
          category: "提高难度",
          title: "补一组 C/D 档图论题",
          detail: "最短路上做两次松弛即可。",
          relatedProblems: [
            {
              platform: "Codeforces",
              id: "1900D",
              name: "Small GCD",
              difficulty: 1800,
              source: "submission",
              reason: "补一次 C/D 档的构造",
            },
          ],
          basis: "近 30 天 WA 率 41%",
        },
      ],
      followUp: [
        {
          suggestionRef: "补一组 C/D 档图论题",
          status: "in-progress",
          comments: "已完成 3/8",
        },
      ],
    },
  ],
  consultHistory: [
    {
      createdAt: new Date("2026-11-21T09:00:00.000Z"),
      sessionId: "session-1",
      question: "线段树学完了，接下来做什么应用",
      result: {
        reply: "先做树上问题，再碰懒标记。",
        problems: [
          {
            platform: "Luogu",
            id: "P3372",
            name: "线段树模板",
            difficulty: 5,
            source: "pack-segtree",
            reason: "练区间修改",
          },
        ],
        kbRefs: [{ id: "pack-segtree", kind: "pack", note: "配套题单" }],
        gaps: [{ topic: "树链剖分", reason: "题单里没有" }],
      },
      rejected: [
        {
          kind: "problem",
          key: "Luogu/P9999",
          reason: "不在本次注入的候选题目内",
        },
      ],
      inputSummary: "提交 60 / 共 120 条",
    },
  ],
  lists: [
    {
      id: "list-graph-1",
      name: "图论补强",
      problems: [
        {
          platform: "Luogu",
          id: "P3371",
          name: "【模板】单源最短路径（弱化版）",
          difficulty: 2,
          tags: [],
        },
      ],
      createdAt: new Date("2026-11-01T08:00:00.000Z"),
      updatedAt: new Date("2026-11-05T08:00:00.000Z"),
    },
  ],
};

/** 序列化后的信封，供「拒绝非法字段」用例做局部替换 */
function envelope(): Record<string, unknown> {
  return JSON.parse(serializeBackup(payload, exportedAt)) as Record<string, unknown>;
}

describe("serializeBackup", () => {
  it("只输出声明过的六个顶层字段", () => {
    const parsed = envelope();

    expect(Object.keys(parsed).sort()).toStrictEqual([
      "analysisHistory",
      "consultHistory",
      "exportedAt",
      "lists",
      "profile",
      "schemaVersion",
      "submissions",
    ]);
    expect(parsed.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(parsed.exportedAt).toBe("2026-12-01T00:19:31.000Z");
  });

  it("把日期写成带时区的 ISO 字符串", () => {
    const parsed = JSON.parse(serializeBackup(payload, exportedAt)) as {
      profile: { updatedAt: string };
      submissions: { submitTime: string }[];
      lists: { createdAt: string; updatedAt: string }[];
    };

    expect(parsed.profile.updatedAt).toBe("2026-11-20T10:00:00.000Z");
    expect(parsed.submissions[0].submitTime).toBe("2025-11-12T13:39:38.000Z");
    expect(parsed.lists[0].createdAt).toBe("2026-11-01T08:00:00.000Z");
    expect(parsed.lists[0].updatedAt).toBe("2026-11-05T08:00:00.000Z");
  });

  it("序列化是白名单：夹带的密钥与内部字段一律不出现", () => {
    const withSecret = {
      ...payload,
      apiKey: "sk-top-level-secret",
      submissions: payload.submissions.map((submission) => ({
        ...submission,
        apiKey: "sk-submission-secret",
      })),
      analysisHistory: payload.analysisHistory.map((result) => ({
        ...result,
        inputHash: "secret-input-hash",
      })),
    } as unknown as BackupPayload;

    const text = serializeBackup(withSecret, exportedAt);

    expect(text).not.toContain("apiKey");
    expect(text).not.toContain("sk-top-level-secret");
    expect(text).not.toContain("sk-submission-secret");
    expect(text).not.toContain("inputHash");
  });

  it("profile 为 null 时明确写出 null", () => {
    const parsed = JSON.parse(
      serializeBackup({ ...payload, profile: null }, exportedAt),
    ) as { profile: unknown };

    expect(parsed.profile).toBeNull();
  });
});

describe("parseBackup", () => {
  it("与序列化往返后保持领域形态", () => {
    expect(parseBackupJson(serializeBackup(payload, exportedAt))).toStrictEqual(payload);
  });

  it("跨平台混合的提交记录都能收窄", () => {
    const restored = parseBackupJson(serializeBackup(payload, exportedAt));

    expect(restored.submissions.map((submission) => submission.platform))
      .toStrictEqual(["Luogu", "Codeforces"]);
    expect(restored.submissions[1].problem.platform).toBe("Codeforces");
    expect(restored.submissions[1].submitContest).toStrictEqual({
      contestId: 1900,
      index: "D",
    });
  });

  it("题单里的题目走同一套题目收窄", () => {
    const restored = parseBackupJson(serializeBackup(payload, exportedAt));

    expect(restored.lists[0].problems[0]).toStrictEqual({
      platform: "Luogu",
      id: "P3371",
      name: "【模板】单源最短路径（弱化版）",
      difficulty: 2,
      tags: [],
    });
  });

  it("分析历史按 AnalysisResult 收窄，非法项报出下标", () => {
    expect(() =>
      parseBackup({ ...envelope(), analysisHistory: [{ summary: "缺 suggestions" }] }),
    ).toThrow(/analysisHistory\[0\] 无法解析/);
  });

  it("分析历史里的题目引用必须带来源", () => {
    const [result] = (envelope() as { analysisHistory: Record<string, unknown>[] })
      .analysisHistory;
    const suggestions = result.suggestions as Record<string, unknown>[];
    const withoutSource = {
      ...suggestions[0],
      relatedProblems: [{ platform: "Codeforces", id: "1900D", name: "Small GCD", difficulty: 1800, reason: "" }],
    };

    expect(() =>
      parseBackup({
        ...envelope(),
        analysisHistory: [{ ...result, suggestions: [withoutSource] }],
      }),
    ).toThrow(/analysisHistory\[0\] 无法解析/);
  });

  it("拒绝非法 JSON 文本", () => {
    expect(() => parseBackupJson("{")).toThrow("备份文件不是有效的 JSON");
  });

  it("拒绝非对象", () => {
    expect(() => parseBackup([])).toThrow("备份文件必须是对象");
  });

  it("拒绝缺失或未知的 schemaVersion", () => {
    expect(() => parseBackup({ ...envelope(), schemaVersion: undefined }))
      .toThrow("schemaVersion 必须是整数");
    expect(() => parseBackup({ ...envelope(), schemaVersion: 1 }))
      .toThrow("不支持的备份格式版本 1");
    // v2 的 relatedProblems 是裸题目、没有来源与理由，语义不同，不能静默接受
    expect(() => parseBackup({ ...envelope(), schemaVersion: 2 }))
      .toThrow("不支持的备份格式版本 2");
  });

  it("拒绝非法的 exportedAt", () => {
    // 无时区的时间串不能靠 Date.parse 放行
    expect(() => parseBackup({ ...envelope(), exportedAt: "2026-12-01 00:19:31" }))
      .toThrow("exportedAt 必须是带时区的 ISO 时间字符串");
  });

  it("拒绝缺失的顶层数组", () => {
    expect(() => parseBackup({ ...envelope(), submissions: {} }))
      .toThrow("submissions 必须是数组");
    expect(() => parseBackup({ ...envelope(), analysisHistory: undefined }))
      .toThrow("analysisHistory 必须是数组");
    expect(() => parseBackup({ ...envelope(), consultHistory: undefined }))
      .toThrow("consultHistory 必须是数组");
    expect(() => parseBackup({ ...envelope(), lists: null }))
      .toThrow("lists 必须是数组");
  });

  it("拒绝字段不合规的提交记录", () => {
    expect(() =>
      parseBackup({
        ...envelope(),
        submissions: [{ ...payload.submissions[0], platform: "luogu" }],
      }),
    ).toThrow("submissions[0] 字段不符合预期");

    expect(() =>
      parseBackup({
        ...envelope(),
        submissions: [{
          ...payload.submissions[0],
          // 记录与题目的平台不一致：导出侧拼装错误的信号
          problem: { ...payload.submissions[0].problem, platform: "Codeforces" },
        }],
      }),
    ).toThrow("submissions[0] 字段不符合预期");
  });

  it("拒绝画像字段类型错误", () => {
    expect(() =>
      parseBackup({
        ...envelope(),
        profile: { ...payload.profile, shortTermGoal: 42 },
      }),
    ).toThrow("profile.shortTermGoal 必须是字符串");

    expect(() => parseBackup({ ...envelope(), profile: "猫娘" }))
      .toThrow("profile 必须是对象或 null");
  });

  it("拒绝非法的水平定位与每周题量", () => {
    expect(() =>
      parseBackup({ ...envelope(), profile: { ...payload.profile, level: "expert" } }),
    ).toThrow("profile.level 必须是");

    expect(() =>
      parseBackup({
        ...envelope(),
        profile: { ...payload.profile, weeklyProblems: -3 },
      }),
    ).toThrow("profile.weeklyProblems 必须是非负整数或 null");

    expect(() =>
      parseBackup({
        ...envelope(),
        profile: { ...payload.profile, weeklyProblems: 12.5 },
      }),
    ).toThrow("profile.weeklyProblems 必须是非负整数或 null");
  });

  it("每周题量为 null 时原样往返", () => {
    const restored = parseBackupJson(
      serializeBackup(
        { ...payload, profile: { ...payload.profile!, weeklyProblems: null } },
        exportedAt,
      ),
    );

    expect(restored.profile?.weeklyProblems).toBeNull();
  });

  it("拒绝题单 id 重复", () => {
    const [list] = (envelope() as { lists: unknown[] }).lists;

    expect(() => parseBackup({ ...envelope(), lists: [list, list] }))
      .toThrow("lists 中存在重复的 id");
  });

  it("拒绝题单缺少题目数组", () => {
    const [list] = (envelope() as { lists: Record<string, unknown>[] }).lists;
    const withoutProblems = {
      id: list.id,
      name: list.name,
      createdAt: list.createdAt,
      updatedAt: list.updatedAt,
    };

    expect(() =>
      parseBackup({ ...envelope(), lists: [withoutProblems] }),
    ).toThrow("lists[0].problems 必须是数组");
  });
});

describe("咨询记录", () => {
  it("往返后保留会话 id、时间、推荐题目与剔除记录", () => {
    const restored = parseBackupJson(serializeBackup(payload, exportedAt));
    const [turn] = restored.consultHistory;

    expect(turn.sessionId).toBe("session-1");
    expect(turn.createdAt).toStrictEqual(new Date("2026-11-21T09:00:00.000Z"));
    expect(turn.result.problems[0]).toStrictEqual({
      platform: "Luogu",
      id: "P3372",
      name: "线段树模板",
      difficulty: 5,
      source: "pack-segtree",
      reason: "练区间修改",
    });
    expect(turn.result.kbRefs[0].kind).toBe("pack");
    expect(turn.rejected).toStrictEqual([
      {
        kind: "problem",
        key: "Luogu/P9999",
        reason: "不在本次注入的候选题目内",
      },
    ]);
  });

  it("序列化是白名单：夹带在咨询记录里的内部字段不出现", () => {
    const withSecret = {
      ...payload,
      consultHistory: payload.consultHistory.map((turn) => ({
        ...turn,
        id: 42,
        apiKey: "sk-consult-secret",
      })),
    } as unknown as BackupPayload;

    const text = serializeBackup(withSecret, exportedAt);

    expect(text).not.toContain("apiKey");
    expect(text).not.toContain("sk-consult-secret");
    expect(text).not.toContain('"id": 42');
  });

  it("拒绝非法的知识库引用类型", () => {
    const [turn] = (envelope() as { consultHistory: Record<string, unknown>[] })
      .consultHistory;
    const result = turn.result as Record<string, unknown>;

    expect(() =>
      parseBackup({
        ...envelope(),
        consultHistory: [
          {
            ...turn,
            result: { ...result, kbRefs: [{ id: "pack-x", kind: "book" }] },
          },
        ],
      }),
    ).toThrow("consultHistory[0].result 无法解析");
  });

  it("拒绝缺失的结果数组", () => {
    const [turn] = (envelope() as { consultHistory: Record<string, unknown>[] })
      .consultHistory;
    const result = turn.result as Record<string, unknown>;
    const withoutGaps = { ...result };

    delete withoutGaps.gaps;

    expect(() =>
      parseBackup({
        ...envelope(),
        consultHistory: [{ ...turn, result: withoutGaps }],
      }),
    ).toThrow("consultHistory[0].result 无法解析");
  });

  it("拒绝空的会话 id 与问题", () => {
    const [turn] = (envelope() as { consultHistory: Record<string, unknown>[] })
      .consultHistory;

    expect(() =>
      parseBackup({ ...envelope(), consultHistory: [{ ...turn, sessionId: "" }] }),
    ).toThrow("consultHistory[0].sessionId 必须是非空字符串");

    expect(() =>
      parseBackup({ ...envelope(), consultHistory: [{ ...turn, question: "" }] }),
    ).toThrow("consultHistory[0].question 必须是非空字符串");
  });
});

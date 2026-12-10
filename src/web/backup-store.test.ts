import { EMPTY_SUBMISSION_METRICS } from '../domain/submission';
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyBackup, readBackupSource } from "./backup-store";
import type { BackupConsultTurn, BackupPayload } from "./backup-format";

const mocks = vi.hoisted(() => ({
  submissionsToArray: vi.fn(),
  submissionsBulkGet: vi.fn(),
  submissionsBulkPut: vi.fn(),
  analysisLogToArray: vi.fn(),
  analysisLogBulkAdd: vi.fn(),
  analysisLogOrderBy: vi.fn(),
  consultLogToArray: vi.fn(),
  consultLogBulkAdd: vi.fn(),
  consultLogOrderBy: vi.fn(),
  profileGet: vi.fn(),
  profilePut: vi.fn(),
  listsToArray: vi.fn(),
  listsBulkGet: vi.fn(),
  listsBulkPut: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("./storage/db", () => ({
  PROFILE_RECORD_ID: "local",
  db: {
    transaction: mocks.transaction,
    submissions: {
      toArray: mocks.submissionsToArray,
      bulkGet: mocks.submissionsBulkGet,
      bulkPut: mocks.submissionsBulkPut,
    },
    analysisLog: {
      toArray: mocks.analysisLogToArray,
      bulkAdd: mocks.analysisLogBulkAdd,
      orderBy: mocks.analysisLogOrderBy,
    },
    consultLog: {
      toArray: mocks.consultLogToArray,
      bulkAdd: mocks.consultLogBulkAdd,
      orderBy: mocks.consultLogOrderBy,
    },
    profile: {
      get: mocks.profileGet,
      put: mocks.profilePut,
    },
    problemLists: {
      toArray: mocks.listsToArray,
      bulkGet: mocks.listsBulkGet,
      bulkPut: mocks.listsBulkPut,
    },
  },
}));

const analysisResult = {
  summary: "近期偏中档题。",
  suggestions: [
    {
      category: "提高难度" as const,
      title: "补图论 C/D 题",
      relatedProblems: [],
      basis: "WA 率偏高",
    },
  ],
};

function makeConsultTurn(
  overrides: Partial<BackupConsultTurn> = {},
): BackupConsultTurn {
  return {
    createdAt: new Date("2026-11-21T09:00:00.000Z"),
    sessionId: "session-1",
    question: "线段树学完了，接下来做什么应用",
    result: {
      reply: "先做树上问题。",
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
      { kind: "problem", key: "Luogu/P9999", reason: "不在本次注入的候选题目内" },
    ],
    inputSummary: "提交 60 / 共 120 条",
    ...overrides,
  };
}

function makePayload(): BackupPayload {
  return {
    profile: {
      displayName: "猫娘",
      level: "competitive",
      goal: "xcpc",
      focus: "数据结构",
      shortTermGoal: "CF 1900",
      longTermGoal: "XCPC 银牌",
      weeklyProblems: 40,
      notes: "",
      updatedAt: new Date("2026-11-20T10:00:00.000Z"),
    },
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
        submitContest: null,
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
    analysisHistory: [analysisResult],
    consultHistory: [makeConsultTurn()],
    lists: [
      {
        id: "list-graph-1",
        name: "图论补强",
        problems: [],
        createdAt: new Date("2026-11-01T08:00:00.000Z"),
        updatedAt: new Date("2026-11-05T08:00:00.000Z"),
      },
    ],
  };
}

describe("applyBackup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // 事务替身：直接执行回调，其余表操作由各自的 mock 承担
    mocks.transaction.mockImplementation(
      (_mode: string, ...args: unknown[]) => {
        const run = args.at(-1);

        return typeof run === "function" ? run() : undefined;
      },
    );
    mocks.submissionsBulkGet.mockImplementation((keys: unknown[]) =>
      keys.map(() => undefined),
    );
    mocks.listsBulkGet.mockImplementation((keys: unknown[]) =>
      keys.map(() => undefined),
    );
    mocks.analysisLogToArray.mockResolvedValue([]);
    mocks.consultLogToArray.mockResolvedValue([]);
  });

  it("写入五类数据并给出合并计数", async () => {
    const summary = await applyBackup(makePayload());

    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.submissionsBulkPut).toHaveBeenCalledWith(
      makePayload().submissions,
    );
    expect(mocks.listsBulkPut).toHaveBeenCalledWith(makePayload().lists);
    expect(mocks.profilePut).toHaveBeenCalledWith({
      ...makePayload().profile,
      id: "local",
    });
    expect(summary).toStrictEqual({
      submissions: { added: 2, overwritten: 0 },
      analysisHistory: { added: 1, skipped: 0 },
      consultHistory: { added: 1, skipped: 0 },
      lists: { added: 1, overwritten: 0 },
      profile: "restored",
    });
  });

  it("咨询记录保留原始时间与会话 id，多轮追问不会被拆散", async () => {
    await applyBackup(makePayload());

    const [entries] = mocks.consultLogBulkAdd.mock.calls[0] as [
      Record<string, unknown>[],
    ];

    expect(entries[0]).toStrictEqual({
      createdAt: new Date("2026-11-21T09:00:00.000Z"),
      sessionId: "session-1",
      question: "线段树学完了，接下来做什么应用",
      result: makeConsultTurn().result,
      rejected: makeConsultTurn().rejected,
      inputSummary: "提交 60 / 共 120 条",
    });
  });

  it("同一条咨询重复导入不再追加，并标记为跳过", async () => {
    mocks.consultLogToArray.mockResolvedValue([
      { id: 1, ...makeConsultTurn() },
    ]);

    const summary = await applyBackup(makePayload());

    expect(summary.consultHistory).toStrictEqual({ added: 0, skipped: 1 });
    expect(mocks.consultLogBulkAdd).not.toHaveBeenCalled();
  });

  it("同一问题在不同时间问两次仍各自保留", async () => {
    const later = makeConsultTurn({
      createdAt: new Date("2026-11-28T09:00:00.000Z"),
    });

    mocks.consultLogToArray.mockResolvedValue([{ id: 1, ...makeConsultTurn() }]);

    const summary = await applyBackup({
      ...makePayload(),
      consultHistory: [later],
    });

    expect(summary.consultHistory).toStrictEqual({ added: 1, skipped: 0 });
    expect(mocks.consultLogBulkAdd).toHaveBeenCalledTimes(1);
  });

  it("已存在的提交与题单计入覆盖数", async () => {
    mocks.submissionsBulkGet.mockResolvedValue([
      makePayload().submissions[0],
      undefined,
    ]);
    mocks.listsBulkGet.mockResolvedValue([makePayload().lists[0]]);

    const summary = await applyBackup(makePayload());

    expect(summary.submissions).toStrictEqual({ added: 1, overwritten: 1 });
    expect(summary.lists).toStrictEqual({ added: 0, overwritten: 1 });
  });

  it("同一份分析重复导入不再追加，并标记为跳过", async () => {
    mocks.analysisLogToArray.mockResolvedValue([
      {
        id: 1,
        createdAt: new Date("2026-11-01T00:00:00.000Z"),
        result: analysisResult,
        inputSummary: "12 条提交记录",
        inputHash: "abc123",
      },
    ]);

    const summary = await applyBackup(makePayload());

    expect(summary.analysisHistory).toStrictEqual({ added: 0, skipped: 1 });
    expect(mocks.analysisLogBulkAdd).not.toHaveBeenCalled();
  });

  it("包内分析按顺序接在库中最后一条之后，指纹带 imported: 前缀", async () => {
    mocks.analysisLogToArray.mockResolvedValue([
      {
        id: 1,
        createdAt: new Date("2027-01-01T00:00:00.000Z"),
        result: { summary: "旧记录", suggestions: [] },
        inputSummary: "旧",
        inputHash: "abc123",
      },
    ]);

    await applyBackup(makePayload(), new Date("2026-12-01T00:00:00.000Z"));

    const [entries] = mocks.analysisLogBulkAdd.mock.calls[0] as [
      { createdAt: Date; inputHash: string; inputSummary: string }[],
    ];

    expect(entries[0].createdAt.getTime())
      .toBeGreaterThan(new Date("2027-01-01T00:00:00.000Z").getTime());
    expect(entries[0].inputHash.startsWith("imported:")).toBe(true);
    expect(entries[0].inputSummary).toBe("从备份包导入");
  });

  it("profile 为 null 时保留本地画像", async () => {
    const summary = await applyBackup({ ...makePayload(), profile: null });

    expect(summary.profile).toBe("unchanged");
    expect(mocks.profilePut).not.toHaveBeenCalled();
  });
});

describe("readBackupSource", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.analysisLogOrderBy.mockReturnValue({ toArray: mocks.analysisLogToArray });
    mocks.consultLogOrderBy.mockReturnValue({ toArray: mocks.consultLogToArray });
  });

  it("提交按时间升序、题单按创建时间升序，并剥掉画像的存储主键", async () => {
    const payload = makePayload();
    mocks.submissionsToArray.mockResolvedValue([
      payload.submissions[1],
      payload.submissions[0],
    ]);
    mocks.analysisLogToArray.mockResolvedValue([
      { createdAt: new Date("2026-11-01T00:00:00.000Z"), result: analysisResult },
    ]);
    mocks.consultLogToArray.mockResolvedValue([
      { id: 3, ...makeConsultTurn() },
    ]);
    mocks.profileGet.mockResolvedValue({ ...payload.profile, id: "local" });
    mocks.listsToArray.mockResolvedValue(payload.lists);

    const source = await readBackupSource();

    expect(source.submissions).toStrictEqual(payload.submissions);
    expect(source.analysisHistory).toStrictEqual([analysisResult]);
    expect(source.lists).toStrictEqual(payload.lists);
    expect(source.profile).toStrictEqual(payload.profile);
    expect(source.profile).not.toHaveProperty("id");
  });

  it("咨询记录剥掉自增主键，按时间升序输出", async () => {
    const earlier = makeConsultTurn({
      createdAt: new Date("2026-11-01T09:00:00.000Z"),
      sessionId: "session-0",
    });
    const later = makeConsultTurn();

    mocks.submissionsToArray.mockResolvedValue([]);
    mocks.analysisLogToArray.mockResolvedValue([]);
    mocks.profileGet.mockResolvedValue(undefined);
    mocks.listsToArray.mockResolvedValue([]);
    mocks.consultLogToArray.mockResolvedValue([
      { id: 2, ...later },
      { id: 1, ...earlier },
    ]);

    const source = await readBackupSource();

    expect(source.consultHistory).toStrictEqual([earlier, later]);
    expect(source.consultHistory[0]).not.toHaveProperty("id");
  });

  it("没有任何画像时导出为 null", async () => {
    mocks.submissionsToArray.mockResolvedValue([]);
    mocks.analysisLogToArray.mockResolvedValue([]);
    mocks.consultLogToArray.mockResolvedValue([]);
    mocks.profileGet.mockResolvedValue(undefined);
    mocks.listsToArray.mockResolvedValue([]);

    const source = await readBackupSource();

    expect(source.profile).toBeNull();
    expect(source).toStrictEqual({
      profile: null,
      submissions: [],
      analysisHistory: [],
      consultHistory: [],
      lists: [],
    });
  });
});

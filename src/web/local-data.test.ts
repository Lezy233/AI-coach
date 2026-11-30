import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearLocalData, countLocalData } from "./local-data";

const mocks = vi.hoisted(() => ({
  submissionsCount: vi.fn(),
  analysisLogCount: vi.fn(),
  accountsCount: vi.fn(),
  listsCount: vi.fn(),
  profileCount: vi.fn(),
  submissionsClear: vi.fn(),
  analysisLogClear: vi.fn(),
  accountsClear: vi.fn(),
  listsClear: vi.fn(),
  profileClear: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("./storage/db", () => ({
  db: {
    transaction: mocks.transaction,
    submissions: {
      count: mocks.submissionsCount,
      clear: mocks.submissionsClear,
    },
    analysisLog: {
      count: mocks.analysisLogCount,
      clear: mocks.analysisLogClear,
    },
    platformAccounts: {
      count: mocks.accountsCount,
      clear: mocks.accountsClear,
    },
    problemLists: { count: mocks.listsCount, clear: mocks.listsClear },
    profile: { count: mocks.profileCount, clear: mocks.profileClear },
  },
}));

describe("countLocalData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("汇总五张表的条数，画像折算为布尔", async () => {
    mocks.submissionsCount.mockResolvedValue(1234);
    mocks.analysisLogCount.mockResolvedValue(5);
    mocks.accountsCount.mockResolvedValue(3);
    mocks.listsCount.mockResolvedValue(2);
    mocks.profileCount.mockResolvedValue(1);

    expect(await countLocalData()).toStrictEqual({
      submissions: 1234,
      analysisHistory: 5,
      accounts: 3,
      lists: 2,
      profile: true,
    });
  });

  it("没有画像时 profile 为 false", async () => {
    mocks.submissionsCount.mockResolvedValue(0);
    mocks.analysisLogCount.mockResolvedValue(0);
    mocks.accountsCount.mockResolvedValue(0);
    mocks.listsCount.mockResolvedValue(0);
    mocks.profileCount.mockResolvedValue(0);

    const counts = await countLocalData();

    expect(counts.profile).toBe(false);
  });
});

describe("clearLocalData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transaction.mockImplementation(
      (_mode: string, ...args: unknown[]) => {
        const run = args.at(-1);

        return typeof run === "function" ? run() : undefined;
      },
    );
  });

  it("在单个事务里清空全部用户数据表", async () => {
    await clearLocalData();

    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.submissionsClear).toHaveBeenCalledTimes(1);
    expect(mocks.analysisLogClear).toHaveBeenCalledTimes(1);
    expect(mocks.accountsClear).toHaveBeenCalledTimes(1);
    expect(mocks.profileClear).toHaveBeenCalledTimes(1);
    expect(mocks.listsClear).toHaveBeenCalledTimes(1);
  });

  it("事务模式为读写，且把五张表都登记进事务范围", async () => {
    await clearLocalData();

    const call = mocks.transaction.mock.calls[0] as unknown[];
    const registeredTables = call.slice(1, -1).length;

    expect(call[0]).toBe("rw");
    expect(registeredTables).toBe(5);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Problem } from '../domain/problem'
import { knowledgeBase } from '../kb'
import {
  DEMO_ANALYSIS_HASH_PREFIX,
  DEMO_CONSULT_SESSION_ID,
  buildDemoSubmissions,
  demoSubmissionKeys,
  hasDemoData,
  loadDemoData,
  removeDemoData,
} from './demo-data'

const mocks = vi.hoisted(() => ({
  putSubmissions: vi.fn(),
  transaction: vi.fn(),
  submissionsBulkDelete: vi.fn(),
  submissionsBulkGet: vi.fn(),
  analysisLogToArray: vi.fn(),
  analysisLogBulkDelete: vi.fn(),
  analysisLogAdd: vi.fn(),
  consultLogAdd: vi.fn(),
  consultLogWhere: vi.fn(),
  consultLogEquals: vi.fn(),
  consultLogDelete: vi.fn(),
  consultLogCount: vi.fn(),
}))

vi.mock('./submission-store', () => ({ putSubmissions: mocks.putSubmissions }))

vi.mock('./storage/db', () => ({
  db: {
    transaction: mocks.transaction,
    submissions: {
      bulkDelete: mocks.submissionsBulkDelete,
      bulkGet: mocks.submissionsBulkGet,
    },
    analysisLog: {
      toArray: mocks.analysisLogToArray,
      bulkDelete: mocks.analysisLogBulkDelete,
      add: mocks.analysisLogAdd,
    },
    consultLog: {
      add: mocks.consultLogAdd,
      where: mocks.consultLogWhere,
    },
  },
}))

const now = new Date('2026-12-08T00:00:00.000Z')

beforeEach(() => {
  vi.clearAllMocks()
  mocks.transaction.mockImplementation((_mode: string, ...args: unknown[]) => {
    const run = args.at(-1)

    return typeof run === 'function' ? run() : undefined
  })
  mocks.consultLogWhere.mockReturnValue({ equals: mocks.consultLogEquals })
  mocks.consultLogEquals.mockReturnValue({
    delete: mocks.consultLogDelete,
    count: mocks.consultLogCount,
  })
  mocks.analysisLogToArray.mockResolvedValue([])
  mocks.consultLogCount.mockResolvedValue(0)
  mocks.submissionsBulkGet.mockResolvedValue([])
})

describe('示例数据夹具', () => {
  it('题目名与题号都取自内置知识库题单，编号落在远离真实记录的高位区间', () => {
    const submissions = buildDemoSubmissions(now)

    expect(submissions).toHaveLength(17)

    for (const submission of submissions) {
      expect(submission.platform).toBe('Luogu')
      expect(submission.problem.platform).toBe('Luogu')
      expect(submission.submitId).toBeGreaterThan(9_000_000_000)
      expect(submission.problem.name.length).toBeGreaterThan(0)
    }
  })

  it('提交时间按「距今 N 天」生成，永远看起来是最近的', () => {
    const submissions = buildDemoSubmissions(now)
    const times = submissions.map((item) => item.submitTime.getTime())

    expect(Math.max(...times)).toBeLessThanOrEqual(now.getTime())
    expect(Math.min(...times)).toBeGreaterThan(now.getTime() - 30 * 24 * 60 * 60 * 1000)
  })

  it('主键与提交记录一一对应，移除时不会误删用户数据', () => {
    const keys = demoSubmissionKeys()

    expect(keys).toHaveLength(buildDemoSubmissions(now).length)
    expect(keys[0]).toStrictEqual(['Luogu', 9_000_000_001])
  })

  it('每道示例题的题号与题目名都能在内置知识库题单里找到', () => {
    const known = new Map<string, Problem>(
      knowledgeBase.packs.flatMap((pack) =>
        pack.problems.map(
          (problem) => [`${problem.platform}/${problem.id}`, problem] as const,
        ),
      ),
    )

    for (const submission of buildDemoSubmissions(now)) {
      const key = `${submission.problem.platform}/${submission.problem.id}`
      const problem = known.get(key)

      expect(problem, `${key} 不在知识库题单里`).toBeDefined()
      expect(submission.problem.name).toBe(problem?.name)
      expect(submission.problem.difficulty).toBe(problem?.difficulty)
    }
  })
})

describe('loadDemoData', () => {
  it('写入提交、一次体检与一轮咨询，且都带示例标记', async () => {
    await loadDemoData(now)

    expect(mocks.putSubmissions).toHaveBeenCalledWith(buildDemoSubmissions(now))

    const [analysis] = mocks.analysisLogAdd.mock.calls[0] as [
      { inputHash: string; inputSummary: string },
    ]

    expect(analysis.inputHash.startsWith(DEMO_ANALYSIS_HASH_PREFIX)).toBe(true)
    expect(analysis.inputSummary).toBe('示例数据')

    const [consult] = mocks.consultLogAdd.mock.calls[0] as [{ sessionId: string }]

    expect(consult.sessionId).toBe(DEMO_CONSULT_SESSION_ID)
  })

  it('重复载入不会堆出重复记录：先删掉旧的示例条目', async () => {
    mocks.analysisLogToArray.mockResolvedValue([
      { id: 1, inputHash: `${DEMO_ANALYSIS_HASH_PREFIX}analysis` },
      { id: 2, inputHash: 'real-fingerprint' },
    ])

    await loadDemoData(now)

    expect(mocks.analysisLogBulkDelete).toHaveBeenCalledWith([1])
    expect(mocks.consultLogDelete).toHaveBeenCalledTimes(1)
  })
})

describe('removeDemoData', () => {
  it('只删示例主键与带标记的记录', async () => {
    mocks.analysisLogToArray.mockResolvedValue([
      { id: 1, inputHash: `${DEMO_ANALYSIS_HASH_PREFIX}analysis` },
      { id: 2, inputHash: 'real-fingerprint' },
    ])

    await removeDemoData()

    expect(mocks.submissionsBulkDelete).toHaveBeenCalledWith(demoSubmissionKeys())
    expect(mocks.analysisLogBulkDelete).toHaveBeenCalledWith([1])
    expect(mocks.consultLogEquals).toHaveBeenCalledWith(DEMO_CONSULT_SESSION_ID)
  })

  it('没有示例分析记录时不发空删除', async () => {
    await removeDemoData()

    expect(mocks.analysisLogBulkDelete).not.toHaveBeenCalled()
  })
})

describe('hasDemoData', () => {
  it('三类标记任一命中即为 true', async () => {
    mocks.submissionsBulkGet.mockResolvedValue([undefined, undefined])
    mocks.analysisLogToArray.mockResolvedValue([])
    mocks.consultLogCount.mockResolvedValue(1)

    expect(await hasDemoData()).toBe(true)
  })

  it('全部为空时为 false', async () => {
    mocks.submissionsBulkGet.mockResolvedValue([undefined])
    mocks.analysisLogToArray.mockResolvedValue([{ id: 2, inputHash: 'real' }])
    mocks.consultLogCount.mockResolvedValue(0)

    expect(await hasDemoData()).toBe(false)
  })
})

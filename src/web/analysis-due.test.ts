import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ANALYSIS_DUE_MIN_DAYS,
  ANALYSIS_DUE_MIN_NEW_SUBMISSIONS,
  evaluateAnalysisDue,
  isAnalysisDueDismissed,
  readAnalysisDueDismissal,
  writeAnalysisDueDismissal,
} from './analysis-due'

const DAY_MS = 24 * 60 * 60 * 1000
const now = new Date('2026-12-08T00:00:00.000Z')

function daysAgo(days: number): Date {
  return new Date(now.getTime() - days * DAY_MS)
}

describe('evaluateAnalysisDue', () => {
  it('没有提交记录时不提示', () => {
    expect(evaluateAnalysisDue({ submissionCount: 0, lastAnalysis: null, now }))
      .toStrictEqual({ due: false, newSubmissions: null, daysSince: null, reason: '' })
  })

  it('从未体检且有提交时提示', () => {
    const due = evaluateAnalysisDue({ submissionCount: 12, lastAnalysis: null, now })

    expect(due.due).toBe(true)
    expect(due.daysSince).toBeNull()
    expect(due.reason).toContain('还没有做过体检')
    expect(due.reason).toContain('12')
  })

  it('新增提交达到阈值即提示，与天数无关', () => {
    const due = evaluateAnalysisDue({
      submissionCount: 100 + ANALYSIS_DUE_MIN_NEW_SUBMISSIONS,
      lastAnalysis: { createdAt: daysAgo(1), submissionCount: 100 },
      now,
    })

    expect(due.due).toBe(true)
    expect(due.newSubmissions).toBe(ANALYSIS_DUE_MIN_NEW_SUBMISSIONS)
    expect(due.reason).toContain(`新增 ${ANALYSIS_DUE_MIN_NEW_SUBMISSIONS} 条`)
  })

  it('新增不多且时间不久时不提示', () => {
    const due = evaluateAnalysisDue({
      submissionCount: 105,
      lastAnalysis: { createdAt: daysAgo(2), submissionCount: 100 },
      now,
    })

    expect(due.due).toBe(false)
    expect(due.newSubmissions).toBe(5)
    expect(due.reason).toBe('')
  })

  it('时间到了且确有新增时提示', () => {
    const due = evaluateAnalysisDue({
      submissionCount: 103,
      lastAnalysis: { createdAt: daysAgo(ANALYSIS_DUE_MIN_DAYS), submissionCount: 100 },
      now,
    })

    expect(due.due).toBe(true)
    expect(due.daysSince).toBe(ANALYSIS_DUE_MIN_DAYS)
    expect(due.reason).toContain(`已 ${ANALYSIS_DUE_MIN_DAYS} 天`)
    expect(due.reason).toContain('新增 3 条')
  })

  it('时间到了但没有任何新增时不提示：此时点生成只会命中指纹去重', () => {
    const due = evaluateAnalysisDue({
      submissionCount: 100,
      lastAnalysis: { createdAt: daysAgo(30), submissionCount: 100 },
      now,
    })

    expect(due.due).toBe(false)
    expect(due.newSubmissions).toBe(0)
  })

  it('导入的历史没有提交数快照时退化为只看天数', () => {
    const due = evaluateAnalysisDue({
      submissionCount: 100,
      lastAnalysis: { createdAt: daysAgo(ANALYSIS_DUE_MIN_DAYS + 1) },
      now,
    })

    expect(due.due).toBe(true)
    expect(due.newSubmissions).toBeNull()
    expect(due.reason).not.toContain('新增')
  })

  it('提交数比快照少（清库后重新导入）不会得到负数', () => {
    const due = evaluateAnalysisDue({
      submissionCount: 10,
      lastAnalysis: { createdAt: daysAgo(1), submissionCount: 100 },
      now,
    })

    expect(due.newSubmissions).toBe(0)
    expect(due.due).toBe(false)
  })
})

describe('稍后提醒的关闭状态', () => {
  it('提交数没有增长且未过期时保持关闭', () => {
    const dismissal = { submissionCount: 100, dismissedAt: daysAgo(1) }

    expect(isAnalysisDueDismissed(dismissal, 100, now)).toBe(true)
    expect(isAnalysisDueDismissed(dismissal, 90, now)).toBe(true)
  })

  it('提交数继续增长后重新提示', () => {
    const dismissal = { submissionCount: 100, dismissedAt: daysAgo(1) }

    expect(isAnalysisDueDismissed(dismissal, 101, now)).toBe(false)
  })

  it('超过一周后失效，避免永久静音', () => {
    const dismissal = { submissionCount: 100, dismissedAt: daysAgo(ANALYSIS_DUE_MIN_DAYS) }

    expect(isAnalysisDueDismissed(dismissal, 100, now)).toBe(false)
  })

  it('没有关闭记录时不算关闭', () => {
    expect(isAnalysisDueDismissed(null, 100, now)).toBe(false)
  })
})

describe('关闭状态的存取', () => {
  class MemoryStorage implements Storage {
    private readonly map = new Map<string, string>()

    get length(): number {
      return this.map.size
    }

    clear(): void {
      this.map.clear()
    }

    getItem(key: string): string | null {
      return this.map.get(key) ?? null
    }

    key(index: number): string | null {
      return [...this.map.keys()][index] ?? null
    }

    removeItem(key: string): void {
      this.map.delete(key)
    }

    setItem(key: string, value: string): void {
      this.map.set(key, value)
    }
  }

  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
      configurable: true,
      writable: true,
    })
  })

  afterEach(() => {
    if (original === undefined) {
      Reflect.deleteProperty(globalThis, 'localStorage')
    } else {
      Object.defineProperty(globalThis, 'localStorage', original)
    }
  })

  it('写入后能读回，提交数与时间都保留', () => {
    writeAnalysisDueDismissal(120, now)

    expect(readAnalysisDueDismissal()).toStrictEqual({ submissionCount: 120, dismissedAt: now })
  })

  it('没有记录时返回 null', () => {
    expect(readAnalysisDueDismissal()).toBeNull()
  })

  it('内容损坏时按未关闭处理', () => {
    globalThis.localStorage.setItem('ai-coach:analysis-due-dismissed', '不是 JSON')
    expect(readAnalysisDueDismissal()).toBeNull()

    globalThis.localStorage.setItem(
      'ai-coach:analysis-due-dismissed',
      JSON.stringify({ submissionCount: '很多', dismissedAt: now.toISOString() }),
    )
    expect(readAnalysisDueDismissal()).toBeNull()
  })

  it('localStorage 不可用时不抛错', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      get() {
        throw new Error('denied')
      },
      configurable: true,
    })

    expect(readAnalysisDueDismissal()).toBeNull()
    expect(() => writeAnalysisDueDismissal(1, now)).not.toThrow()
  })
})

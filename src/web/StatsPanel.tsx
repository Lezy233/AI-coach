import { useId, useMemo, useState } from 'react'
import { ActivityCalendar, type Activity, type Labels } from 'react-activity-calendar'
import 'react-activity-calendar/tooltips.css'
import { PLATFORMS, type Platform } from '../domain/platform'
import { computeStats } from '../domain/stats'
import { bucketDifficulties } from '../domain/stats-view'
import type { Submission } from '../domain/submission'
import { DifficultyBars, TagDonut } from './StatsCharts'

export type StatsPanelProps = {
  subs: Submission[]
}

const percentFormatter = new Intl.NumberFormat('zh-CN', {
  style: 'percent',
  maximumFractionDigits: 1,
})

const PLATFORM_LABELS: Record<Platform, string> = {
  Luogu: '洛谷',
  Codeforces: 'Codeforces',
  AtCoder: 'AtCoder',
  LeetCode: 'LeetCode',
  LeetCodeCN: '力扣',
  HDU: 'HDU',
  POJ: 'POJ',
  UVA: 'UVA',
  CFGym: 'CF Gym',
  QOJ: 'QOJ',
  NowCoder: '牛客',
  Other: '其它',
}

const DIFFICULTY_CAPTIONS: Partial<Record<Platform, string>> = {
  Codeforces: '按 rating，每 100 一档',
  CFGym: '按 rating，每 100 一档',
  AtCoder: '按 IRT 估计难度，每 400 一档',
}

const CALENDAR_LABELS: Labels = {
  months: [
    '1月',
    '2月',
    '3月',
    '4月',
    '5月',
    '6月',
    '7月',
    '8月',
    '9月',
    '10月',
    '11月',
    '12月',
  ],
  weekdays: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
  legend: {
    less: '少',
    more: '多',
  },
}

const CALENDAR_THEME = {
  light: ['#f4f3ec', '#e9d5ff', '#d8b4fe', '#c084fc', '#aa3bff'],
  dark: ['#1f2028', '#3b2a4d', '#5b3a78', '#8b5cf6', '#c084fc'],
}

// 只把 computeStats 的 byDay 结果映射成日历组件需要的格式，不参与统计。
function toCalendarActivities(byDay: Record<string, number>): Activity[] {
  return Object.keys(byDay)
    .sort()
    .map((date) => ({
      date,
      count: byDay[date],
      level: Math.min(byDay[date], 4),
    }))
}

/** 至少 AC 过一次的去重题目数 */
function countSolvedProblems(submissions: readonly Submission[]): number {
  const solved = new Set<string>()

  for (const submission of submissions) {
    if (submission.submitStatus === 'AC') {
      solved.add(`${submission.problem.platform}\u0000${submission.problem.id}`)
    }
  }

  return solved.size
}

/**
 * 提交统计：默认只看「全部」的每日提交，切到具体平台才展开难度与标签分布。
 *
 * 难度与标签都按平台分开展示，因为口径不可比——洛谷是档位、Codeforces 是 rating、
 * AtCoder 是 IRT 估计值，混在一张图里会得到没有意义的数字。
 */
export function StatsPanel({ subs }: StatsPanelProps) {
  const titleId = useId()
  const [selected, setSelected] = useState<Platform | 'all'>('all')

  const platforms = useMemo(() => {
    const present = new Set(subs.map((submission) => submission.platform))

    return PLATFORMS.filter((platform) => present.has(platform))
  }, [subs])

  // 数据变化后原先选中的平台可能已经不存在，退回「全部」而不是渲染空图
  const active = selected === 'all' || platforms.includes(selected) ? selected : 'all'

  const scoped = useMemo(
    () => (active === 'all' ? subs : subs.filter((submission) => submission.platform === active)),
    [subs, active],
  )

  const stats = useMemo(() => computeStats(scoped), [scoped])
  const solved = useMemo(() => countSolvedProblems(scoped), [scoped])
  const activities = useMemo(() => toCalendarActivities(stats.byDay), [stats.byDay])

  const difficulty = active === 'all' ? undefined : stats.acceptedByDifficulty[0]
  const tags = active === 'all' ? undefined : stats.acceptedByTag[0]
  const buckets = useMemo(
    () => (difficulty === undefined ? [] : bucketDifficulties(difficulty)),
    [difficulty],
  )

  return (
    <section className="stats-panel" aria-labelledby={titleId}>
      <h2 id={titleId}>提交统计</h2>

      {subs.length === 0 ? (
        <p className="stats-empty">暂无提交记录。</p>
      ) : (
        <>
          <div className="stats-platforms" role="group" aria-label="按平台查看">
            <button
              type="button"
              className="stats-platform"
              aria-pressed={active === 'all'}
              onClick={() => setSelected('all')}
            >
              全部
            </button>
            {platforms.map((platform) => (
              <button
                key={platform}
                type="button"
                className="stats-platform"
                aria-pressed={active === platform}
                onClick={() => setSelected(platform)}
              >
                {PLATFORM_LABELS[platform]}
              </button>
            ))}
          </div>

          <dl className="stats-summary">
            <div>
              <dt>提交数</dt>
              <dd>{stats.total}</dd>
            </div>
            <div>
              <dt>AC 率</dt>
              <dd>{percentFormatter.format(stats.acceptedRate)}</dd>
            </div>
            <div>
              <dt>AC 题数</dt>
              <dd>{solved}</dd>
            </div>
          </dl>

          <div className="stats-block">
            <h3>每日提交</h3>
            <div className="stats-calendar">
              <ActivityCalendar
                data={activities}
                labels={CALENDAR_LABELS}
                theme={CALENDAR_THEME}
                weekStart={1}
                showWeekdayLabels={['mon', 'wed', 'fri']}
                showTotalCount={false}
                blockSize={11}
                blockMargin={3}
                blockRadius={2}
                fontSize={12}
                tooltips={{
                  activity: {
                    text: (activity) => `${activity.date}：${activity.count} 次提交`,
                  },
                }}
              />
            </div>
          </div>

          {difficulty !== undefined && buckets.length > 0 && (
            <div className="stats-block">
              <h3>难度分布</h3>
              <p className="stats-caption">
                {`已 AC 的题目数 · ${DIFFICULTY_CAPTIONS[difficulty.platform] ?? '按平台难度档位'}`}
              </p>
              <div className="stats-chart-scroll">
                <DifficultyBars
                  buckets={buckets}
                  caption={DIFFICULTY_CAPTIONS[difficulty.platform] ?? '按平台难度档位'}
                />
              </div>
            </div>
          )}

          {tags !== undefined && (
            <div className="stats-block">
              <h3>标签分布</h3>
              <p className="stats-caption">按标签出现次数统计；一道题有多个标签时会分别计入</p>
              <TagDonut distribution={tags} />
            </div>
          )}
        </>
      )}
    </section>
  )
}

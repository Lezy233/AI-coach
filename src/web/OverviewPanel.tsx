import { useId, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Submission } from '../domain/submission'
import { evaluateAnalysisDue, isAnalysisDueDismissed, readAnalysisDueDismissal } from './analysis-due'
import { hrefOf } from './routes'
import { StatsPanel } from './StatsPanel'
import { db } from './storage/db'

function formatDate(value: Date): string {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: false,
  }).format(value)
}

type OverviewPanelProps = {
  subs: Submission[]
}

/**
 * 概览：进来先看到「我现在什么水平、接下来该干什么」。
 *
 * 统计、日历与最近一次体检的结论都只读现算，不新增任何落库结构；
 * 「该做体检了」沿用体检面板的同一套判定与关闭状态，两处不会各说各话。
 */
export function OverviewPanel({ subs }: OverviewPanelProps) {
  const titleId = useId()
  const statusTitleId = useId()

  const snapshot = useLiveQuery(async () => {
    const [submissionCount, latest] = await Promise.all([
      db.submissions.count(),
      db.analysisLog.orderBy('createdAt').reverse().first(),
    ])

    return { submissionCount, latest: latest ?? null }
  }, [])

  const due = useMemo(() => {
    if (snapshot === undefined) {
      return null
    }

    const now = new Date()
    const evaluated = evaluateAnalysisDue({
      submissionCount: snapshot.submissionCount,
      lastAnalysis: snapshot.latest,
      now,
    })

    if (!evaluated.due || isAnalysisDueDismissed(readAnalysisDueDismissal(), snapshot.submissionCount, now)) {
      return null
    }

    return evaluated
  }, [snapshot])

  const latest = snapshot?.latest ?? null

  return (
    <>
      <StatsPanel subs={subs} />

      <section className="overview-card" aria-labelledby={statusTitleId}>
        <h2 id={statusTitleId}>训练状态</h2>

        {snapshot === undefined ? (
          <p className="overview-empty" role="status" aria-live="polite">正在读取本地数据…</p>
        ) : latest === null ? (
          <p className="overview-empty">
            还没有体检记录。导入提交记录后做一次体检，这里会显示结论与下一步建议。
          </p>
        ) : (
          <>
            {due !== null && (
              <p className="overview-due" role="note">
                {due.reason}建议做一次体检。
              </p>
            )}

            <p className="overview-meta">
              {`上次体检 ${formatDate(latest.createdAt)} · ${latest.inputSummary}`}
            </p>
            <p className="overview-summary">{latest.result.summary}</p>

            {latest.result.suggestions.length > 0 && (
              <ol className="overview-suggestions">
                {latest.result.suggestions.slice(0, 3).map((suggestion, index) => (
                  <li key={`${index}-${suggestion.title}`}>
                    <span className="overview-category">{suggestion.category}</span>
                    <span>{suggestion.title}</span>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}

        <a className="overview-link" href={hrefOf('analysis')}>
          {latest === null ? '去做第一次体检' : '查看完整结论'}
        </a>
      </section>

      <section className="overview-card" aria-labelledby={titleId}>
        <h2 id={titleId}>快捷入口</h2>
        <ul className="overview-actions">
          <li><a href={hrefOf('consult')}>向教练提问</a></li>
          <li><a href={hrefOf('lists')}>管理题单</a></li>
          <li><a href={hrefOf('settings', 'account')}>绑定账号 / 填写画像</a></li>
          <li><a href={hrefOf('settings', 'data')}>导入记录 / 备份数据</a></li>
        </ul>
      </section>
    </>
  )
}

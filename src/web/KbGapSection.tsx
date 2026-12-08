import { useId, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  collectKbGaps,
  renderKbGapMarkdown,
  type KbGapEntry,
} from '../domain/kb-gaps'
import { knowledgeBase } from '../kb'
import { Note } from './Note'
import { db } from './storage/db'

type GapStatus = 'idle' | 'success' | 'error'

function formatDate(value: Date): string {
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', hour12: false }).format(value)
}

function createGapFilename(generatedAt: Date): string {
  const stamp = generatedAt.toISOString().slice(0, 10)

  return `kb-gaps-${stamp}.md`
}

function downloadMarkdown(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')

  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

function GapEntry({ entry }: { entry: KbGapEntry }) {
  return (
    <li className="kb-gap">
      <p className="kb-gap-head">
        <span className="kb-gap-topic">{entry.topic}</span>
        <span className="kb-gap-count">{`${entry.occurrences} 次 · 最近 ${formatDate(entry.lastSeenAt)}`}</span>
      </p>

      {entry.variants.length > 0 && (
        <p className="kb-gap-variants">{`其它写法：${entry.variants.join('、')}`}</p>
      )}

      {entry.questions.length > 0 && (
        <ul className="kb-gap-samples">
          {entry.questions.map((question) => (
            <li key={`q-${question}`}>{`问：${question}`}</li>
          ))}
        </ul>
      )}

      {entry.reasons.length > 0 && (
        <ul className="kb-gap-samples">
          {entry.reasons.map((reason) => (
            <li key={`r-${reason}`}>{`理由：${reason}`}</li>
          ))}
        </ul>
      )}
    </li>
  )
}

/**
 * 知识库扩容清单：把咨询里模型标记的「知识库未覆盖」汇总成待办。
 *
 * 清单完全由 `consultLog` 与当前知识库派生，不落库：知识库补上并重新构建后，
 * 对应条目自动从「待补充」移入「已覆盖」，不需要任何手工勾选。
 *
 * 这里同样没有编辑入口——扩容清单只负责「告诉你缺什么」，补文档只能改 `docs/kb/`。
 * 导出成 markdown 是为了让它能贴进 issue 或对着写文档。
 */
export function KbGapSection() {
  const titleId = useId()
  const feedbackId = useId()
  const [status, setStatus] = useState<GapStatus>('idle')
  const [message, setMessage] = useState('')

  const entries = useLiveQuery(() => db.consultLog.orderBy('createdAt').toArray(), [])
  const report = useMemo(() => collectKbGaps(
    // 领域层只认「时间 + 提问 + 缺口」，不依赖落库记录的完整形状
    (entries ?? []).map((entry) => ({
      createdAt: entry.createdAt,
      question: entry.question,
      gaps: entry.result.gaps,
    })),
    knowledgeBase,
  ), [entries])
  const loading = entries === undefined

  const handleCopy = async () => {
    try {
      if (globalThis.navigator?.clipboard === undefined) {
        throw new Error('当前环境不支持剪贴板')
      }

      await globalThis.navigator.clipboard.writeText(renderKbGapMarkdown(report, new Date()))
      setStatus('success')
      setMessage(`已复制清单 Markdown：待补充 ${report.pending.length} 条。`)
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误'

      setStatus('error')
      setMessage(`复制失败：${reason}。可以改用「下载 .md」。`)
    }
  }

  const handleDownload = () => {
    const generatedAt = new Date()

    try {
      downloadMarkdown(
        createGapFilename(generatedAt),
        renderKbGapMarkdown(report, generatedAt),
      )
      setStatus('success')
      setMessage(`已下载清单：待补充 ${report.pending.length} 条，已覆盖 ${report.covered.length} 条。`)
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误'

      setStatus('error')
      setMessage(`下载失败：${reason}`)
    }
  }

  return (
    <section className="kb-gaps" aria-labelledby={titleId}>
      <h3 id={titleId} className="kb-section-title">
        扩容清单
      </h3>

      <Note summary="这份清单怎么来的">
        由咨询记录派生：把模型在回答里标记为「知识库未覆盖」的知识点去重汇总，按被提到的次数排序。
        清单不落库——补上对应文档并重新构建后，条目会自动从「待补充」移到「已覆盖」。
      </Note>

      {loading ? (
        <p className="kb-meta">正在读取咨询记录…</p>
      ) : (
        <p className="kb-meta">
          {`扫描 ${report.turnsScanned} 轮咨询 · 缺口被提到 ${report.mentions} 次 · 待补充 ${report.pending.length} 条 · 已覆盖 ${report.covered.length} 条`}
        </p>
      )}

      <div className="kb-gaps-actions">
        <button
          type="button"
          className="kb-gaps-button"
          onClick={() => void handleCopy()}
          disabled={loading}
        >
          复制 Markdown
        </button>
        <button
          type="button"
          className="kb-gaps-button"
          onClick={handleDownload}
          disabled={loading}
        >
          下载 .md
        </button>
      </div>

      <p
        id={feedbackId}
        className="kb-gaps-feedback"
        data-kind={status}
        role={status === 'error' ? 'alert' : 'status'}
        aria-live="polite"
      >
        {message}
      </p>

      {!loading && report.pending.length === 0 && (
        <p className="kb-gaps-empty">
          {report.mentions === 0
            ? '还没有记录到知识库缺口：提问时模型没有标记过任何「知识库未覆盖」的知识点。'
            : '模型提到过的缺口都已被现有知识库覆盖，暂无需要补充的条目。'}
        </p>
      )}

      {report.pending.length > 0 && (
        <ol className="kb-gap-list">
          {report.pending.map((entry) => (
            <GapEntry key={entry.key} entry={entry} />
          ))}
        </ol>
      )}

      {report.covered.length > 0 && (
        <details className="kb-gaps-covered">
          <summary>{`已覆盖（${report.covered.length}）`}</summary>
          <ul className="kb-covered-list">
            {report.covered.map((entry) => (
              <li key={entry.key}>
                <span className="kb-gap-topic">{entry.topic}</span>
                <span className="kb-gap-count">
                  {`${entry.occurrences} 次 → 命中${entry.coverage.kind === 'tip' ? '技巧' : '题单'}「${entry.coverage.label}」中的「${entry.coverage.term}」`}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

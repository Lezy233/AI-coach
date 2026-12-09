import { useId, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Problem } from '../domain/problem'
import { createProblemListId, type ProblemList } from '../domain/problem-list'
import { computeListProgress } from '../domain/list-progress'
import {
  parsePastedProblems,
  type ParsePastedProblemsResult,
} from '../domain/list-parse'
import { getProblemUrl } from './analysis-log'
import { Note } from './Note'
import { db } from './storage/db'
import { readSubmissions } from './submission-store'

type ListsStatus = 'idle' | 'busy' | 'success' | 'error'

/**
 * 题单展示名：v1 不抓题目名（`Problem.name` 为空串），
 * 因此未命名题单回退成「首题题号 等 N 题」，避免界面上出现一排空白卡片。
 */
function describeListName(name: string, problems: Problem[]): string {
  const trimmed = name.trim()

  if (trimmed !== '') {
    return trimmed
  }

  if (problems.length === 0) {
    return '未命名题单'
  }

  const first = problems[0]

  return problems.length === 1 ? first.id : `${first.id} 等 ${problems.length} 题`
}

function ProblemReference({ problem }: { problem: Problem }) {
  const href = getProblemUrl(problem)

  if (href === null) {
    return <span className="lists-problem-id">{problem.id}</span>
  }

  return (
    <a
      className="lists-problem-id"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {problem.id}
    </a>
  )
}

/**
 * 题单面板：粘贴解析 → 预览 → 保存，以及已有题单的完成度列表。
 *
 * 解析是纯函数的本地行为（不抓题目名、不发请求），保存后才写 Dexie；
 * 完成度每次渲染由 `computeListProgress` 现算，提交记录变化会自动反映在进度上。
 */
export function ProblemListsPanel() {
  const titleId = useId()
  const textId = useId()
  const nameId = useId()
  const feedbackId = useId()

  const [raw, setRaw] = useState('')
  const [parsed, setParsed] = useState<ParsePastedProblemsResult | null>(null)
  const [listName, setListName] = useState('')
  const [status, setStatus] = useState<ListsStatus>('idle')
  const [message, setMessage] = useState('')
  /** 待确认删除的题单 id；null 表示当前不在确认态 */
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)

  const lists = useLiveQuery(() => db.problemLists.toArray(), [])
  const submissions = useLiveQuery(() => readSubmissions(), [])

  const isBusy = status === 'busy'
  const orderedLists = lists === undefined
    ? []
    : [...lists].sort(
      (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
    )

  const handleParse = () => {
    const result = parsePastedProblems(raw)

    setParsed(result)

    if (result.problems.length === 0) {
      setStatus('error')
      setMessage(
        result.ignoredLines.length === 0
          ? '没有可解析的内容，请先粘贴题号或题目链接。'
          : `没有识别到题号（忽略 ${result.ignoredLines.length} 行）。`,
      )
      return
    }

    setStatus('success')
    setMessage(`识别到 ${result.problems.length} 题 / 忽略 ${result.ignoredLines.length} 行。`)
  }

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (parsed === null || parsed.problems.length === 0) {
      setStatus('error')
      setMessage('请先解析出至少一道题再保存。')
      return
    }

    const problemCount = parsed.problems.length
    const pending = parsed.problems

    setStatus('busy')
    setMessage('正在保存题单…')

    try {
      const now = new Date()
      const name = listName.trim()
      const savedName = describeListName(name, pending)

      await db.problemLists.put({
        id: createProblemListId(),
        name,
        problems: pending,
        createdAt: now,
        updatedAt: now,
      })

      setParsed(null)
      setRaw('')
      setListName('')
      setStatus('success')
      setMessage(`已保存「${savedName}」，共 ${problemCount} 题。`)
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误'

      setStatus('error')
      setMessage(`保存失败：${reason}`)
    }
  }

  const handleDelete = async (list: ProblemList) => {
    setStatus('busy')
    setMessage(`正在删除「${describeListName(list.name, list.problems)}」…`)

    try {
      await db.problemLists.delete(list.id)
      setPendingDeleteId(null)
      setStatus('success')
      setMessage('已删除该题单；提交记录与分析历史不受影响。')
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误'

      setStatus('error')
      setMessage(`删除失败：${reason}`)
    }
  }

  const previewProblems = parsed?.problems ?? []

  return (
    <section
      className="lists-panel"
      aria-labelledby={titleId}
      aria-busy={isBusy}
    >
      <h2 id={titleId}>题单</h2>
      <p className="lists-note">
        粘贴题号或题目链接，每行可以放多个，解析后确认无误再保存。
      </p>
      <Note summary="支持哪些写法">
        支持裸洛谷题号（如 P1001）、洛谷题目链接与 Codeforces 题目链接。
        解析只在本地进行，不抓题目名，因此保存后按题号显示。
      </Note>

      <form className="lists-form" onSubmit={(event) => void handleSave(event)}>
        <div className="settings-field">
          <label htmlFor={textId}>粘贴题号或链接</label>
          <textarea
            id={textId}
            value={raw}
            rows={6}
            spellCheck={false}
            placeholder={'P1001\nhttps://www.luogu.com.cn/problem/P1002\nhttps://codeforces.com/problemset/problem/1234/B'}
            disabled={isBusy}
            aria-describedby={feedbackId}
            onChange={(event) => {
              setRaw(event.target.value)
              setParsed(null)
              setStatus('idle')
              setMessage(parsed === null ? '' : '内容已修改，重新解析后才会更新预览。')
            }}
          />
        </div>

        <div className="lists-actions">
          <button
            type="button"
            className="lists-secondary"
            onClick={handleParse}
            disabled={isBusy}
          >
            解析
          </button>
        </div>

        {previewProblems.length > 0 && (
          <div className="lists-preview">
            <p className="lists-preview-summary">
              识别到 {previewProblems.length} 题 / 忽略 {parsed?.ignoredLines.length ?? 0} 行
            </p>

            <ol className="lists-preview-items">
              {previewProblems.map((problem) => (
                <li key={`${problem.platform}-${problem.id}`}>
                  <span className="lists-platform">{problem.platform}</span>
                  <ProblemReference problem={problem} />
                </li>
              ))}
            </ol>

            {parsed !== null && parsed.ignoredLines.length > 0 && (
              <div className="lists-ignored">
                <p className="lists-ignored-title">未识别的行（已跳过）</p>
                <ul>
                  {parsed.ignoredLines.map((line, index) => (
                    <li key={`${index}-${line}`}>{line}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="settings-field">
              <label htmlFor={nameId}>题单名称（可留空，留空按题号显示）</label>
              <input
                id={nameId}
                type="text"
                value={listName}
                maxLength={60}
                disabled={isBusy}
                placeholder="例如：DP 入门 20 题"
                onChange={(event) => setListName(event.target.value)}
              />
            </div>

            <div className="lists-actions">
              <button type="submit" className="lists-primary" disabled={isBusy}>
                {isBusy ? '保存中…' : '保存题单'}
              </button>
            </div>
          </div>
        )}
      </form>

      {message !== '' && (
        <p
          id={feedbackId}
          className="lists-feedback"
          data-kind={status}
          role={status === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          {message}
        </p>
      )}

      <h3 className="lists-collection-title">已有题单</h3>

      {lists === undefined ? (
        <p className="lists-empty" role="status" aria-live="polite">正在读取题单…</p>
      ) : orderedLists.length === 0 ? (
        <p className="lists-empty">还没有题单。粘贴题号并保存后，这里会显示完成进度。</p>
      ) : (
        <ul className="lists-collection">
          {orderedLists.map((list) => {
            const progress = computeListProgress(list, submissions ?? [])
            const complete = progress.total > 0 && progress.solved === progress.total
            const confirming = pendingDeleteId === list.id

            return (
              <li key={list.id} className="lists-row">
                <div className="lists-row-main">
                  <span className="lists-name">
                    {describeListName(list.name, list.problems)}
                  </span>
                  <span
                    className="lists-progress"
                    data-complete={complete ? 'true' : 'false'}
                  >
                    通过 {progress.solved}/{progress.total}
                    <span className="lists-progress-sub"> · 已尝试 {progress.attempted}</span>
                  </span>
                </div>

                {confirming ? (
                  <div className="lists-confirm" role="group" aria-label="确认删除题单">
                    <button
                      type="button"
                      className="lists-danger"
                      disabled={isBusy}
                      onClick={() => void handleDelete(list)}
                    >
                      确认删除
                    </button>
                    <button
                      type="button"
                      className="lists-secondary"
                      disabled={isBusy}
                      autoFocus
                      onClick={() => {
                        setPendingDeleteId(null)
                        setStatus('idle')
                        setMessage('已取消删除，题单未做改动。')
                      }}
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="lists-danger"
                    disabled={isBusy}
                    onClick={() => {
                      setPendingDeleteId(list.id)
                      setStatus('idle')
                      setMessage(`确认删除「${describeListName(list.name, list.problems)}」？仅删除题单，不影响提交记录。`)
                    }}
                  >
                    删除
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

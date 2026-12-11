import { useId, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { requestChatCompletionResult } from '../analysis/client'
import { formatOverBudgetMessage, formatTokenUsage } from '../analysis/budget'
import { parseConsultResultJson } from '../analysis/consult-parse'
import { buildConsultMessages } from '../analysis/consult-prompt'
import { buildAdviceLedger } from '../domain/advice-ledger'
import type { ConsultProblemRef } from '../domain/consult'
import { computeStats } from '../domain/stats'
import { knowledgeBase } from '../kb'
import { resolveBaseUrl } from './ai-providers'
import { resolveAnalysisParams } from './analysis-params'
import { getProblemUrl } from './analysis-log'
import { createConsultSessionId, groupConsultSessions } from './consult-log'
import { useSettings } from './hooks/useSettings'
import { MarkdownBlocks } from './MarkdownBlocks'
import { Note } from './Note'
import { db, PROFILE_RECORD_ID, type ConsultLogEntry } from './storage/db'
import { readSubmissions } from './submission-store'

type ConsultStatus = 'idle' | 'busy' | 'success' | 'error'

/** 参与「已给建议台账」的历史体检条数；更早的建议对「别重复」没有增量价值 */
const CONSULT_ADVICE_HISTORY_LIMIT = 12

/** 知识库条目标题：咨询结果只带 id，展示时补上人类可读的名称 */
const KB_TITLES = new Map<string, string>([
  ...knowledgeBase.tips.map((tip) => [tip.id, tip.title] as const),
  ...knowledgeBase.packs.map((pack) => [pack.id, pack.name] as const),
])

/** 空态时给出的示例问题：对应「比赛遇新知识点 / 学完想应用 / 赛前准备」三类真实需求 */
const EXAMPLE_QUESTIONS = [
  '比赛时遇到一个没学过的知识点，给我一些题目',
  '线段树的基本原理学完了，接下来想做点应用',
  '下周打 XCPC 赛制的新生赛，我还能准备什么',
]

function formatDateTime(value: Date): string {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: false,
  }).format(value)
}

function sourceLabel(problem: ConsultProblemRef): string {
  if (problem.source === null) {
    return ''
  }

  const title = KB_TITLES.get(problem.source)

  return title === undefined ? '来自本地题单' : `来自题单包「${title}」`
}

function ProblemChip({ problem }: { problem: ConsultProblemRef }) {
  const label = problem.name === null
    ? problem.id
    : `${problem.id} ${problem.name}`.trim()
  const href = getProblemUrl({
    platform: problem.platform,
    id: problem.id,
    name: problem.name ?? '',
  })

  if (href === null) {
    return <span className="consult-problem">{label}</span>
  }

  return (
    <a
      className="consult-problem"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {label}
    </a>
  )
}

function TurnView({ entry }: { entry: ConsultLogEntry }) {
  const { result } = entry

  return (
    <article className="consult-turn">
      <h3 className="consult-question">{entry.question}</h3>

      <MarkdownBlocks text={result.reply} prefix="consult" />

      {result.problems.length > 0 && (
        <section className="consult-block">
          <h4>推荐题目</h4>
          <ul className="consult-problems">
            {result.problems.map((problem) => (
              <li key={`${problem.platform}-${problem.id}`}>
                <ProblemChip problem={problem} />
                {problem.reason !== '' && (
                  <p className="consult-reason">{problem.reason}</p>
                )}
                {sourceLabel(problem) !== '' && (
                  <p className="consult-source">{sourceLabel(problem)}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {result.kbRefs.length > 0 && (
        <section className="consult-block">
          <h4>引用的知识库条目</h4>
          <ul className="consult-refs">
            {result.kbRefs.map((ref) => (
              <li key={ref.id}>
                <span className="consult-ref-kind">{ref.kind === 'tip' ? '技巧' : '题单'}</span>
                <span className="consult-ref-title">{KB_TITLES.get(ref.id) ?? ref.id}</span>
                {ref.note !== '' && <p className="consult-reason">{ref.note}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {result.gaps.length > 0 && (
        <section className="consult-block">
          <h4>知识库未覆盖</h4>
          <ul className="consult-gaps">
            {result.gaps.map((gap, index) => (
              <li key={`${index}-${gap.topic}`}>
                <span className="consult-gap-topic">{gap.topic}</span>
                {gap.reason !== '' && <p className="consult-reason">{gap.reason}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {entry.rejected.length > 0 && (
        <p className="consult-rejected" role="note">
          {`模型给出了 ${entry.rejected.length} 条不在本次候选范围内的引用，已剔除：${entry.rejected.map((item) => item.key).join('、')}`}
        </p>
      )}

      <p className="consult-turn-meta">
        {`${formatDateTime(entry.createdAt)} · ${entry.inputSummary}`}
      </p>

      {entry.usage !== undefined && (
        <p className="consult-turn-usage">
          {`本次 token：${formatTokenUsage({
            usage: entry.usage,
            estimatedInputTokens: entry.estimatedInputTokens,
          })}`}
        </p>
      )}
    </article>
  )
}

/**
 * 咨询面板：随时提问，按问题检索知识库后生成回答。
 *
 * 与「AI 分析」（体检）的分工：体检是周期性的全面评估，结果落 `analysisLog`；
 * 咨询是问题驱动的即时问答，结果落 `consultLog` 并按会话分组，支持多轮追问。
 * 两者共用同一套 prompt 分节函数与知识库检索层。
 */
export function ConsultPanel() {
  const { settings, ready } = useSettings()
  const titleId = useId()
  const inputId = useId()
  const feedbackId = useId()
  const [status, setStatus] = useState<ConsultStatus>('idle')
  const [message, setMessage] = useState('')
  const [draft, setDraft] = useState('')
  /** 当前会话；null 表示下一次提问会开启新会话 */
  const [sessionId, setSessionId] = useState<string | null>(null)
  const controllerRef = useRef<AbortController | null>(null)

  const entries = useLiveQuery(() => db.consultLog.orderBy('createdAt').toArray(), [])
  const sessions = useMemo(() => groupConsultSessions(entries ?? []), [entries])
  const currentSession = sessions.find((session) => session.sessionId === sessionId) ?? null

  const configured = settings.apiKey.trim() !== ''
  const hasApiKey = !ready || configured
  const isBusy = status === 'busy'

  const handleAsk = async () => {
    if (controllerRef.current !== null) {
      return
    }

    const question = draft.trim()

    if (question === '') {
      setStatus('error')
      setMessage('请先写下你的问题。')
      return
    }

    const apiKey = settings.apiKey.trim()
    const model = settings.model.trim()

    if (apiKey === '') {
      setStatus('error')
      setMessage('尚未配置 API Key，请先到「设置 › AI 配置」填写并保存。')
      return
    }

    if (model === '') {
      setStatus('error')
      setMessage('尚未配置模型，请先到「设置 › AI 配置」选择并保存。')
      return
    }

    const controller = new AbortController()
    controllerRef.current = controller
    setStatus('busy')
    setMessage('正在读取本地数据…')

    try {
      const [submissions, profileRecord, lists, analysisHistory] = await Promise.all([
        readSubmissions(),
        db.profile.get(PROFILE_RECORD_ID),
        db.problemLists.toArray(),
        db.analysisLog.orderBy('createdAt').reverse().limit(CONSULT_ADVICE_HISTORY_LIMIT).toArray(),
      ])
      const latestLog = analysisHistory[0] ?? null
      // 台账按时间升序：首次/最近日期与「上次跟进状态」都依赖顺序
      const adviceLedger = buildAdviceLedger(
        [...analysisHistory].reverse().map((entry) => ({
          createdAt: entry.createdAt,
          result: entry.result,
        })),
      )
      // 会话 id 在请求前就定好：失败时不落库，id 作废也不影响任何已有记录
      const targetSessionId = currentSession?.sessionId ?? createConsultSessionId()
      const params = resolveAnalysisParams(settings)

      setMessage('正在检索知识库并生成回答，请稍候…')

      const assembly = buildConsultMessages({
        query: question,
        submissions,
        stats: computeStats(submissions),
        profile: profileRecord ?? null,
        kb: knowledgeBase,
        lists,
        history: currentSession?.turns.map((turn) => ({
          question: turn.question,
          result: turn.result,
        })) ?? [],
        latestAnalysis: latestLog?.result ?? null,
        adviceLedger,
        contextBudget: params.contextBudget,
      })

      // 与体检同一条拦截口径：预算核算由组装层给出，拦在发请求之前
      if (assembly.budget.overBudget) {
        setStatus('error')
        setMessage(formatOverBudgetMessage(assembly.budget))
        return
      }

      const { content, usage } = await requestChatCompletionResult(assembly.messages, {
        apiKey,
        model,
        baseUrl: resolveBaseUrl(settings),
        signal: controller.signal,
        maxTokens: params.maxTokens,
        extraBody: params.extraBody,
      })

      setMessage('正在校验回答…')

      const { result, rejected } = parseConsultResultJson(content, {
        // 白名单必须来自同一次组装，否则会把合法推荐误判成编造
        candidates: assembly.candidates,
        kbIds: assembly.kbIds,
      })

      await db.consultLog.add({
        createdAt: new Date(),
        sessionId: targetSessionId,
        question,
        result,
        rejected,
        inputSummary: assembly.inputSummary,
        // 实测用量与同一份输入的粗估一起存档，只为把「估算 vs 实际」并排给用户看
        usage,
        estimatedInputTokens: assembly.budget.estimatedTokens,
        model,
      })

      setSessionId(targetSessionId)
      setDraft('')
      setStatus('success')
      setMessage(
        rejected.length === 0
          ? '回答完成，已保存。'
          : `回答完成，已保存。模型给出了 ${rejected.length} 条不在候选范围内的引用，已剔除。`,
      )
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setStatus('idle')
        setMessage('已取消本次提问。')
        return
      }

      const reason = error instanceof Error ? error.message : '未知错误'

      setStatus('error')
      setMessage(`提问失败：${reason}`)
    } finally {
      controllerRef.current = null
    }
  }

  const handleCancel = () => {
    controllerRef.current?.abort()
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      void handleAsk()
    }
  }

  return (
    <section
      className="consult-panel"
      aria-labelledby={titleId}
      aria-busy={isBusy}
    >
      <h2 id={titleId}>AI 咨询</h2>

      <Note summary="咨询和体检有什么不同">
        咨询按你的问题检索知识库后直接回答，支持在同一会话里继续追问。
        它只注入最近一部分提交记录，且不做结果缓存——同一个问题再问一次会重新生成。
      </Note>

      {sessions.length > 0 && (
        <div className="consult-sessions">
          <div className="consult-sessions-head">
            <h3>会话</h3>
            <button
              type="button"
              className="consult-secondary"
              onClick={() => setSessionId(null)}
              disabled={isBusy || currentSession === null}
            >
              新咨询
            </button>
          </div>
          <ul className="consult-session-list">
            {sessions.map((session) => (
              <li key={session.sessionId}>
                <button
                  type="button"
                  className="consult-session"
                  aria-current={session.sessionId === currentSession?.sessionId}
                  onClick={() => setSessionId(session.sessionId)}
                  disabled={isBusy}
                >
                  <span className="consult-session-title">{session.title}</span>
                  <span className="consult-session-meta">
                    {`${session.turns.length} 轮 · ${formatDateTime(session.updatedAt)}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {currentSession !== null ? (
        <div className="consult-thread">
          {currentSession.turns.map((turn) => (
            <TurnView key={turn.id ?? `${turn.sessionId}-${turn.createdAt.toISOString()}`} entry={turn} />
          ))}
        </div>
      ) : (
        <div className="consult-empty">
          <p>
            {sessions.length === 0
              ? '还没有咨询记录。可以直接问，也可以点下面的例子改一改再问。'
              : '当前是新咨询：提问后会开启一个独立会话，不带上任何历史。'}
          </p>
          <ul className="consult-examples">
            {EXAMPLE_QUESTIONS.map((example) => (
              <li key={example}>
                <button
                  type="button"
                  className="consult-example"
                  onClick={() => setDraft(example)}
                  disabled={isBusy}
                >
                  {example}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <label className="consult-label" htmlFor={inputId}>
        你的问题
      </label>
      <textarea
        id={inputId}
        className="consult-input"
        rows={3}
        value={draft}
        placeholder="例如：线段树的基本原理学完了，接下来想做点应用"
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={handleKeyDown}
        disabled={isBusy}
        aria-describedby={feedbackId}
      />

      <div className="consult-toolbar">
        <button
          type="button"
          className="consult-primary"
          onClick={() => void handleAsk()}
          disabled={!ready || !configured || isBusy}
        >
          {isBusy ? '生成中…' : '提问'}
        </button>
        {isBusy && (
          <button type="button" className="consult-secondary" onClick={handleCancel}>
            取消
          </button>
        )}
        <span className="consult-hint">Ctrl / ⌘ + Enter 提问</span>
      </div>

      {!hasApiKey && (
        <p className="consult-warning" role="note">
          尚未配置 API Key，请先到「设置 › AI 配置」填写并保存。
        </p>
      )}

      {message !== '' && (
        <p
          id={feedbackId}
          className="consult-feedback"
          data-kind={status}
          role={status === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          {message}
        </p>
      )}
    </section>
  )
}

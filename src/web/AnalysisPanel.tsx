import { useId, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { AnalysisProblemRef, AnalysisResult } from '../domain/analysis'
import { buildAdviceLedger, type AdviceLedgerEntry } from '../domain/advice-ledger'
import type { SubmissionStats } from '../domain/stats'
import { computeStats } from '../domain/stats'
import { requestChatCompletionResult } from '../analysis/client'
import { formatOverBudgetMessage, formatTokenUsage } from '../analysis/budget'
import { parseAnalysisResultJson } from '../analysis/parse'
import { buildAnalysisMessages } from '../analysis/prompt'
import { knowledgeBase } from '../kb'
import { useSettings } from './hooks/useSettings'
import { resolveBaseUrl } from './ai-providers'
import { resolveAnalysisParams } from './analysis-params'
import { db, PROFILE_RECORD_ID } from './storage/db'
import {
  FOLLOW_UP_STATUS_LABELS,
  getProblemUrl,
  summarizeAnalysisInput,
} from './analysis-log'
import {
  analysisCitationSample,
  citationModelLabel,
  consultCitationSample,
  formatCitationRate,
  summarizeCitationQuality,
} from '../domain/citation-quality'
import { Note } from './Note'
import { computeAnalysisFingerprint } from './analysis-fingerprint'
import {
  evaluateAnalysisDue,
  isAnalysisDueDismissed,
  readAnalysisDueDismissal,
  writeAnalysisDueDismissal,
} from './analysis-due'
import { readSubmissions } from './submission-store'

type AnalysisStatus = 'idle' | 'busy' | 'success' | 'error'

/**
 * 参与「已给建议台账」的历史体检条数。
 *
 * 台账只需要覆盖最近若干轮：更早的建议早已被后续轮次覆盖或失效，
 * 全量读出来既浪费也撑大 prompt。
 */
const ADVICE_HISTORY_LIMIT = 12

function formatLogDate(value: Date): string {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: false,
  }).format(value)
}

function ProblemRef({ reference }: { reference: AnalysisProblemRef }) {
  const label = `${reference.id} ${reference.name}`.trim()
  const href = getProblemUrl(reference)
  const source = reference.source === 'submission'
    ? '你提交过的题'
    : `知识库题单 ${reference.source}`

  return (
    <li>
      {href === null ? (
        <span className="analysis-problem">{label}</span>
      ) : (
        <a
          className="analysis-problem"
          href={href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {label}
        </a>
      )}
      {reference.reason !== '' && (
        <p className="analysis-problem-reason">{reference.reason}</p>
      )}
      <p className="analysis-problem-source">{source}</p>
    </li>
  )
}

function SuggestionList({ suggestions }: { suggestions: AnalysisResult['suggestions'] }) {
  if (suggestions.length === 0) {
    return <p className="analysis-empty">本次没有给出建议。</p>
  }

  return (
    <ol className="analysis-suggestions">
      {suggestions.map((suggestion, index) => (
        <li key={`${index}-${suggestion.title}`}>
          <div className="analysis-suggestion-head">
            <span className="analysis-category">{suggestion.category}</span>
            <span className="analysis-title">{suggestion.title}</span>
          </div>
          {suggestion.detail !== undefined && (
            <p className="analysis-detail">{suggestion.detail}</p>
          )}
          {suggestion.relatedProblems.length > 0 && (
            <ul className="analysis-problems">
              {suggestion.relatedProblems.map((reference) => (
                <ProblemRef
                  key={`${reference.platform}-${reference.id}`}
                  reference={reference}
                />
              ))}
            </ul>
          )}
          <p className="analysis-basis">依据：{suggestion.basis}</p>
        </li>
      ))}
    </ol>
  )
}

function ResultView({ result }: { result: AnalysisResult }) {
  return (
    <article className="analysis-result">
      <h3>总结</h3>
      <p className="analysis-summary">{result.summary}</p>

      <h3>建议</h3>
      <SuggestionList suggestions={result.suggestions} />

      {result.followUp !== undefined && result.followUp.length > 0 && (
        <>
          <h3>上轮跟进</h3>
          <ul className="analysis-follow-ups">
            {result.followUp.map((followUp, index) => (
              <li key={`${index}-${followUp.suggestionRef}`}>
                <span
                  className="analysis-badge"
                  data-status={followUp.status}
                >
                  {FOLLOW_UP_STATUS_LABELS[followUp.status]}
                </span>
                <span className="analysis-follow-up-ref">{followUp.suggestionRef}</span>
                {followUp.comments !== '' && (
                  <p className="analysis-detail">{followUp.comments}</p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </article>
  )
}

/**
 * 分析面板：按钮触发一次真实 LLM 分析，结果写入 analysisLog，
 * 面板本身始终从 analysisLog 读最近一条记录渲染。
 *
 * 「该做体检了」只是提示：静态网页没有后台，自动调用会消耗 API 额度且无法中止，
 * 因此判定结果只渲染成一句话，调用永远由用户点击触发。
 */
export function AnalysisPanel() {
  const { settings, ready } = useSettings()
  const titleId = useId()
  const citationTitleId = useId()
  const [status, setStatus] = useState<AnalysisStatus>('idle')
  const [message, setMessage] = useState('')
  const [dismissal, setDismissal] = useState(readAnalysisDueDismissal)
  const controllerRef = useRef<AbortController | null>(null)

  // 三项一起读：分开读会出现「提交数已到、上一条体检还没读出来」的闪烁，
  // 那时会被误判成「从未体检」
  const snapshot = useLiveQuery(async () => {
    const [submissionCount, logCount, latest] = await Promise.all([
      db.submissions.count(),
      db.analysisLog.count(),
      db.analysisLog.orderBy('createdAt').reverse().first(),
    ])

    return { submissionCount, logCount, latest: latest ?? null }
  }, [])

  // 引用质量要同时覆盖体检与咨询：两处都把被白名单剔除的引用落了库，
  // 单看一个面板会漏掉另一半样本
  const citationSamples = useLiveQuery(async () => {
    const [analysisLogs, consultLogs] = await Promise.all([
      db.analysisLog.toArray(),
      db.consultLog.toArray(),
    ])

    return [
      ...analysisLogs.map((entry) => analysisCitationSample(entry)),
      ...consultLogs.map((entry) => consultCitationSample(entry)),
    ]
  }, [])

  const citationQuality = useMemo(
    () => (citationSamples === undefined ? null : summarizeCitationQuality(citationSamples)),
    [citationSamples],
  )

  const configured = settings.apiKey.trim() !== ''
  const hasApiKey = !ready || configured
  const isBusy = status === 'busy'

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

    if (!evaluated.due || isAnalysisDueDismissed(dismissal, snapshot.submissionCount, now)) {
      return null
    }

    return evaluated
  }, [snapshot, dismissal])

  const handleDismissDue = () => {
    if (snapshot === undefined) {
      return
    }

    const now = new Date()

    writeAnalysisDueDismissal(snapshot.submissionCount, now)
    setDismissal({ submissionCount: snapshot.submissionCount, dismissedAt: now })
  }

  const handleAnalyze = async () => {
    if (controllerRef.current !== null) {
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
    setMessage('正在读取提交记录…')

    try {
      const submissions = await readSubmissions()

      if (submissions.length === 0) {
        throw new Error('暂无提交记录，请先导入 JSON。')
      }

      const stats: SubmissionStats = computeStats(submissions)
      // 台账要按时间升序：首次/最近日期与「上次跟进状态」都依赖顺序
      const history = await db.analysisLog
        .orderBy('createdAt')
        .reverse()
        .limit(ADVICE_HISTORY_LIMIT)
        .toArray()
      const previousLog = history[0] ?? null
      const adviceLedger: AdviceLedgerEntry[] = buildAdviceLedger(
        [...history].reverse().map((entry) => ({
          createdAt: entry.createdAt,
          result: entry.result,
        })),
      )
      // 画像现读现用：用户在「用户画像」面板保存后无需重新加载页面。
      // 必须在算指纹之前读——画像进 prompt，也就必须进指纹。
      const profileRecord = await db.profile.get(PROFILE_RECORD_ID)

      // 输入指纹一致说明提交快照、画像、上一轮结果与模型配置都没变，
      // 直接复用已有结果，不再调用模型。
      const inputHash = await computeAnalysisFingerprint({
        submissions,
        config: settings,
        profile: profileRecord ?? null,
        previousResult: previousLog?.result ?? null,
        adviceLedger,
      })

      if (previousLog?.inputHash === inputHash) {
        setStatus('success')
        setMessage('输入未变化，已直接展示上次的分析结果（未重复调用模型）。')
        return
      }

      setMessage('正在生成分析，请稍候…')

      const params = resolveAnalysisParams(settings)
      const assembly = buildAnalysisMessages({
        submissions,
        stats,
        profile: profileRecord ?? null,
        kb: knowledgeBase,
        previousResult: previousLog?.result ?? null,
        adviceLedger,
        contextBudget: params.contextBudget,
      })

      // 拦在发请求之前：超长输入在各家厂商上的表现不一（400、截断、或悄悄丢掉尾部小节），
      // 用户只看到「分析失败」无从下手。预算核算由组装层给出，与注入内容同源。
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

      setMessage('正在校验分析结果…')

      // 白名单与本次注入同源：候选集由同一次组装给出，不各自重算
      const { result, rejected } = parseAnalysisResultJson(content, {
        candidates: assembly.candidates,
      })

      await db.analysisLog.add({
        createdAt: new Date(),
        result,
        inputSummary: summarizeAnalysisInput(submissions),
        inputHash,
        submissionCount: submissions.length,
        rejected,
        // 实测用量与同一份输入的粗估一起存档，只为把「估算 vs 实际」并排给用户看
        usage,
        estimatedInputTokens: assembly.budget.estimatedTokens,
        model,
      })

      setStatus('success')
      setMessage(
        rejected.length === 0
          ? `分析完成，已保存（${submissions.length} 条提交记录）。`
          : `分析完成，已保存（${submissions.length} 条提交记录）；有 ${rejected.length} 个引用题目不在候选范围内，已剔除。`,
      )
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setStatus('idle')
        setMessage('已取消本次分析。')
        return
      }

      const reason = error instanceof Error ? error.message : '未知错误'
      setStatus('error')
      setMessage(`分析失败：${reason}`)
    } finally {
      controllerRef.current = null
    }
  }

  const handleCancel = () => {
    controllerRef.current?.abort()
  }

  const latestLog = snapshot?.latest ?? null
  const logCount = snapshot?.logCount ?? 0

  return (
    <section
      className="analysis-panel"
      aria-labelledby={titleId}
      aria-busy={isBusy}
    >
      <h2 id={titleId}>AI 分析</h2>

      {due !== null && (
        <div className="analysis-due" role="note">
          <p>{due.reason}建议做一次体检。</p>
          <button
            type="button"
            className="analysis-due-dismiss"
            onClick={handleDismissDue}
            disabled={isBusy}
          >
            稍后提醒
          </button>
        </div>
      )}

      <div className="analysis-toolbar">
        <button
          type="button"
          className="analysis-run"
          onClick={handleAnalyze}
          disabled={!ready || !configured || isBusy}
        >
          {isBusy ? '分析中…' : '生成分析'}
        </button>
        {isBusy && (
          <button type="button" className="analysis-cancel" onClick={handleCancel}>
            取消
          </button>
        )}
      </div>

      {!hasApiKey && (
        <p className="analysis-warning" role="note">
          尚未配置 API Key，请先到「设置 › AI 配置」填写并保存。
        </p>
      )}

      {message !== '' && (
        <p
          className="analysis-feedback"
          data-kind={status}
          role={status === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          {message}
        </p>
      )}

      {snapshot === undefined ? (
        <p className="analysis-empty">正在读取本地数据…</p>
      ) : latestLog === null ? (
        <p className="analysis-empty">还没有分析记录，点击上方按钮生成第一条。</p>
      ) : (
        <>
          <p className="analysis-log-meta">
            {`${formatLogDate(latestLog.createdAt)} · ${latestLog.inputSummary} · 历史共 ${logCount} 条`}
          </p>
          {latestLog.usage !== undefined && (
            <p className="analysis-usage">
              {`本次 token：${formatTokenUsage({
                usage: latestLog.usage,
                estimatedInputTokens: latestLog.estimatedInputTokens,
              })}`}
            </p>
          )}
          {latestLog.rejected !== undefined && latestLog.rejected.length > 0 && (
            <p className="analysis-rejected" role="note">
              {`本次有 ${latestLog.rejected.length} 个引用题目不在候选范围内，已剔除：${latestLog.rejected.map((item) => item.key).join('、')}`}
            </p>
          )}
          <ResultView result={latestLog.result} />
        </>
      )}

      <section className="analysis-citation" aria-labelledby={citationTitleId}>
        <h3 id={citationTitleId}>引用幻觉率</h3>

        <Note summary="这个数字是什么，不是什么">
          {'被白名单拦下的引用占比：分母是模型给出的全部引用（体检里的推荐题目，咨询里还包括引用的知识库条目），分子是题号不存在、或不在本次候选范围内的那些。它只说明「引用是否真实存在」，不评价建议是否切题，也不代表回答的其余部分对。样本是本机已有的全部体检与咨询记录。'}
        </Note>

        {citationQuality === null ? (
          <p className="analysis-empty">正在读取分析记录…</p>
        ) : citationQuality.overall.total === 0 ? (
          <p className="analysis-empty">
            还没有可统计的引用：生成一次分析或提一次咨询后再看。
          </p>
        ) : (
          <>
            <p className="analysis-citation-total">
              {`${formatCitationRate(citationQuality.overall)}（剔除 ${citationQuality.overall.rejected} / 总引用 ${citationQuality.overall.total}）`}
            </p>
            <ul className="analysis-citation-models">
              {citationQuality.byModel.map((stat) => (
                <li key={stat.model ?? 'unknown'}>
                  <span className="analysis-citation-model">
                    {citationModelLabel(stat.model)}
                  </span>
                  <span className="analysis-citation-stat">
                    {`${formatCitationRate(stat)}（剔除 ${stat.rejected} / ${stat.total}）`}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </section>
  )
}

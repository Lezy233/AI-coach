import { useId, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CONSULT_PROMPT_VERSION, buildConsultMessages } from '../analysis/consult-prompt'
import { PROMPT_VERSION, buildAnalysisMessages } from '../analysis/prompt'
import { formatOverBudgetMessage } from '../analysis/budget'
import type { ChatMessage } from '../analysis/client'
import { computeStats } from '../domain/stats'
import { KB_VERSION, knowledgeBase } from '../kb'
import { Note } from './Note'
import { foldSubmissionsBlock } from './prompt-preview'
import { resolveAnalysisParams } from './analysis-params'
import { contextBudgetBounds } from './model-catalog'
import { useSettings } from './hooks/useSettings'
import { db, PROFILE_RECORD_ID } from './storage/db'
import { readSubmissions } from './submission-store'

type PreviewMode = 'analysis' | 'consult'

/** 粗估：按字符数 / 4 计，仅用于判断量级 */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

function findContent(messages: readonly ChatMessage[], role: ChatMessage['role']): string {
  return messages.find((message) => message.role === role)?.content ?? ''
}

/**
 * Prompt 检查器：只读展示「当前真实输入」组装出的完整提示词。
 *
 * 数据全部现读：db 里的提交记录 + 现算统计 + 库里的画像 + 本地题单 + 内置知识库，
 * 因此这里看到的内容就是下一次调用时（除历史轮次外）会发给模型的内容。
 * 提交记录正文在渲染层折叠为摘要，原始字符数仍按真实内容统计。
 *
 * 两种模式都支持：咨询模式需要先填一个问题——检索命中情况只有拿到问题才知道，
 * 而这是咨询质量的主要变量，不该只能靠真实调用去试。
 */
export function PromptInspectorPanel() {
  const titleId = useId()
  const queryId = useId()
  const { settings } = useSettings()
  const [mode, setMode] = useState<PreviewMode>('analysis')
  const [query, setQuery] = useState('')

  const source = useLiveQuery(async () => {
    const [submissions, profile, lists, latestLog] = await Promise.all([
      readSubmissions(),
      db.profile.get(PROFILE_RECORD_ID),
      db.problemLists.toArray(),
      db.analysisLog.orderBy('createdAt').reverse().first(),
    ])

    return { submissions, profile: profile ?? null, lists, latestAnalysis: latestLog?.result ?? null }
  }, [])

  const preview = useMemo(() => {
    if (source === undefined) {
      return null
    }

    const trimmedQuery = query.trim()

    if (mode === 'consult' && trimmedQuery === '') {
      return null
    }

    const stats = computeStats(source.submissions)
    const params = resolveAnalysisParams(settings)
    const assembly = mode === 'consult'
      ? buildConsultMessages({
        query: trimmedQuery,
        submissions: source.submissions,
        stats,
        profile: source.profile,
        kb: knowledgeBase,
        lists: source.lists,
        latestAnalysis: source.latestAnalysis,
        contextBudget: params.contextBudget,
      })
      : buildAnalysisMessages({
        submissions: source.submissions,
        stats,
        profile: source.profile,
        kb: knowledgeBase,
        contextBudget: params.contextBudget,
      })
    const messages = assembly.messages

    const systemContent = findContent(messages, 'system')
    const userContent = findContent(messages, 'user')

    return {
      systemContent,
      userContent,
      folded: foldSubmissionsBlock(userContent),
      systemTokens: estimateTokens(systemContent),
      userTokens: estimateTokens(userContent),
      budget: params.contextBudget,
      budgetMax: contextBudgetBounds(params.spec).max,
      report: assembly.budget,
      specKnown: params.spec.known,
      promptLabel: mode === 'consult'
        ? `CONSULT_PROMPT_VERSION ${CONSULT_PROMPT_VERSION}`
        : `PROMPT_VERSION ${PROMPT_VERSION}`,
      messageCount: messages.length,
    }
  }, [source, settings, mode, query])

  const profileLabel = source === undefined
    ? '读取中'
    : source.profile === null
      ? '未填写'
      : source.profile.displayName.trim() === ''
        ? '已填写（未命名）'
        : source.profile.displayName.trim()

  return (
    <section className="inspector-panel" aria-labelledby={titleId}>
      <h2 id={titleId}>Prompt 检查器</h2>

      <Note summary="这里看到的是什么">
        用当前库里的真实数据调用 prompt 组装，只读展示将要发送给模型的内容。
        提交记录正文在渲染层折叠为摘要，避免渲染上千条记录。
        体检模式不含上一轮结果，咨询模式不含历史轮次。
        token 粗估 = 字符数 / 4，只用于判断量级；中文与 JSON 的实际 token 数会有偏差。
      </Note>

      <fieldset className="inspector-modes">
        <legend>预览模式</legend>
        <label>
          <input
            type="radio"
            name="inspector-mode"
            checked={mode === 'analysis'}
            onChange={() => setMode('analysis')}
          />
          <span>体检（按预算注入最近提交 + 难度带展开）</span>
        </label>
        <label>
          <input
            type="radio"
            name="inspector-mode"
            checked={mode === 'consult'}
            onChange={() => setMode('consult')}
          />
          <span>咨询（按问题检索）</span>
        </label>
      </fieldset>

      {mode === 'consult' && (
        <>
          <label className="inspector-label" htmlFor={queryId}>
            预览用的问题
          </label>
          <input
            id={queryId}
            className="inspector-input"
            type="text"
            value={query}
            placeholder="例如：线段树学完了，接下来做什么应用"
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </>
      )}

      {source === undefined ? (
        <p className="inspector-empty" role="status" aria-live="polite">
          正在读取本地数据…
        </p>
      ) : preview === null ? (
        <p className="inspector-empty" role="status" aria-live="polite">
          填一个问题后展示咨询模式将要发送的内容。
        </p>
      ) : (
        <>
          <p className="inspector-meta">
            {`提交 ${source.submissions.length} 条 · 题单 ${source.lists.length} 个 · 画像 ${profileLabel} · ${preview.promptLabel} · KB ${KB_VERSION.slice(0, 8)}`}
          </p>

          <p className="inspector-meta">
            {`注入预算 ${preview.budget.toLocaleString('en-US')} / 上限 ${preview.budgetMax.toLocaleString('en-US')} token · 共 ${preview.messageCount} 条消息`}
            {preview.specKnown ? '' : '（目录暂无该模型规格，按保守默认值推导）'}
          </p>

          <p className="inspector-meta">
            {`实际注入提交记录 ${preview.report.injectedSubmissions} / ${preview.report.totalSubmissions} 条 · 估算输入约 ${preview.report.estimatedTokens.toLocaleString('en-US')} token`}
          </p>

          {preview.report.overBudget && (
            <p className="inspector-warning" role="alert">
              {formatOverBudgetMessage(preview.report)}
            </p>
          )}

          <div className="inspector-blocks">
            <article className="inspector-block">
              <h3>
                {`system 消息 · ${preview.systemContent.length} 字符 · 约 ${preview.systemTokens} token（粗估）`}
              </h3>
              <pre className="inspector-text">{preview.systemContent}</pre>
            </article>

            <article className="inspector-block">
              <h3>
                {`user 消息 · ${preview.userContent.length} 字符 · 约 ${preview.userTokens} token（粗估）`}
              </h3>
              <pre className="inspector-text">
                {preview.folded.summary === null
                  ? preview.userContent
                  : `${preview.folded.before}${preview.folded.summary}${preview.folded.after}`}
              </pre>
            </article>
          </div>

        </>
      )}
    </section>
  )
}

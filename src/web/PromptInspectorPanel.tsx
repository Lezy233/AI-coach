import { useId, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { PROMPT_VERSION, buildAnalysisMessages } from '../analysis/prompt'
import type { ChatMessage } from '../analysis/client'
import { computeStats } from '../domain/stats'
import { KB_VERSION, knowledgeBase } from '../kb'
import { foldSubmissionsBlock } from './prompt-preview'
import { resolveAnalysisParams } from './analysis-params'
import { contextBudgetBounds } from './model-catalog'
import { useSettings } from './hooks/useSettings'
import { db, PROFILE_RECORD_ID } from './storage/db'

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
 * 数据全部现读：db 里的全量提交记录 + 现算统计 + 库里的画像 + 内置知识库，
 * 因此这里看到的内容就是下一次点「生成分析」时（除上一轮结果外）会发给模型的内容。
 * 提交记录正文在渲染层折叠为摘要，原始字符数仍按真实内容统计。
 */
export function PromptInspectorPanel() {
  const titleId = useId()
  const { settings } = useSettings()

  const source = useLiveQuery(async () => {
    const submissions = await db.submissions.toArray()
    const profile = (await db.profile.get(PROFILE_RECORD_ID)) ?? null

    return { submissions, profile }
  }, [])

  const preview = useMemo(() => {
    if (source === undefined) {
      return null
    }

    const stats = computeStats(source.submissions)
    const params = resolveAnalysisParams(settings)
    const messages = buildAnalysisMessages({
      submissions: source.submissions,
      stats,
      profile: source.profile,
      kb: knowledgeBase,
      contextBudget: params.contextBudget,
    })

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
      specKnown: params.spec.known,
    }
  }, [source, settings])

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

      <p className="inspector-note">
        用当前库里的真实数据调用 prompt 组装，只读展示将要发送给模型的内容。提交记录正文在渲染层折叠为摘要，避免渲染上千条记录。
      </p>

      {source === undefined || preview === null ? (
        <p className="inspector-empty" role="status" aria-live="polite">
          正在读取本地数据…
        </p>
      ) : (
        <>
          <p className="inspector-meta">
            {`提交 ${source.submissions.length} 条 · 画像 ${profileLabel} · PROMPT_VERSION ${PROMPT_VERSION} · KB ${KB_VERSION.slice(0, 8)}`}
          </p>

          <p className="inspector-meta">
            {`注入预算 ${preview.budget.toLocaleString('en-US')} / 上限 ${preview.budgetMax.toLocaleString('en-US')} token`}
            {preview.specKnown ? '' : '（目录暂无该模型规格，按保守默认值推导）'}
          </p>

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

          <p className="inspector-footnote">
            token 粗估 = 字符数 / 4，只用于判断量级；中文与 JSON 的实际 token 数会有偏差。
          </p>
        </>
      )}
    </section>
  )
}

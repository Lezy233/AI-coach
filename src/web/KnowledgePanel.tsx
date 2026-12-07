import { useId, useState } from 'react'
import { summarizePack, type KbPack, type KbPackProblem, type KbTip } from '../domain/kb'
import { KB_VERSION, knowledgeBase } from '../kb'
import { getProblemUrl } from './analysis-log'
import { parseInlineSpans, parseMarkdownBlocks } from './markdown-blocks'

function TagList({ tags }: { tags: readonly string[] }) {
  if (tags.length === 0) {
    return null
  }

  return (
    <ul className="kb-tags" aria-label="标签">
      {tags.map((tag, index) => (
        <li key={`${index}-${tag}`} className="kb-tag">
          {tag}
        </li>
      ))}
    </ul>
  )
}

/** 行内代码：技巧正文里大量出现变量名与函数名，用 code 标出来更好读 */
function InlineText({ text }: { text: string }) {
  return (
    <>
      {parseInlineSpans(text).map((span, index) => (
        span.code
          ? <code key={`${index}-code`} className="kb-inline-code">{span.text}</code>
          : <span key={`${index}-text`}>{span.text}</span>
      ))}
    </>
  )
}

/** 技巧正文按 markdown 块渲染：段落、标题、列表、代码块 */
function TipBody({ body }: { body: string }) {
  return (
    <div className="kb-body">
      {parseMarkdownBlocks(body).map((block, index) => {
        const key = `${index}-${block.type}`

        if (block.type === 'code') {
          return (
            <pre key={key} className="kb-code">
              <code>{block.code}</code>
            </pre>
          )
        }

        if (block.type === 'heading') {
          const Heading = block.level === 2 ? 'h4' : 'h5'

          return (
            <Heading key={key} className="kb-subheading">
              <InlineText text={block.text} />
            </Heading>
          )
        }

        if (block.type === 'list') {
          const items = block.items.map((item, itemIndex) => (
            <li key={`${itemIndex}-${item}`}>
              <InlineText text={item} />
            </li>
          ))

          return block.ordered
            ? <ol key={key} className="kb-list">{items}</ol>
            : <ul key={key} className="kb-list">{items}</ul>
        }

        return (
          <p key={key} className="kb-paragraph">
            <InlineText text={block.text} />
          </p>
        )
      })}
    </div>
  )
}

function TipCard({ tip }: { tip: KbTip }) {
  const bodyId = useId()
  const [expanded, setExpanded] = useState(false)

  return (
    <li className="kb-card">
      <button
        type="button"
        className="kb-card-head"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={() => setExpanded((current) => !current)}
      >
        <span className="kb-card-title">{tip.title}</span>
        <TagList tags={tip.tags} />
        <span className="kb-card-toggle">{expanded ? '收起' : '展开'}</span>
      </button>
      <div id={bodyId} hidden={!expanded}>
        <TipBody body={tip.body} />
      </div>
    </li>
  )
}

function PackProblemRow({ problem }: { problem: KbPackProblem }) {
  const href = getProblemUrl(problem)

  return (
    <li className="kb-problem">
      <span className="kb-platform">{problem.platform}</span>
      {href === null ? (
        <span className="kb-problem-id">{problem.id}</span>
      ) : (
        <a
          className="kb-problem-id"
          href={href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {problem.id}
        </a>
      )}
      <span className="kb-topics">
        {problem.topics.length === 0 ? '知识点未标注' : problem.topics.join(' · ')}
      </span>
    </li>
  )
}

function PackCard({ pack }: { pack: KbPack }) {
  const detailId = useId()
  const [expanded, setExpanded] = useState(false)
  const summary = summarizePack(pack)

  return (
    <li className="kb-card">
      <button
        type="button"
        className="kb-card-head"
        aria-expanded={expanded}
        aria-controls={detailId}
        onClick={() => setExpanded((current) => !current)}
      >
        <span className="kb-card-title">{pack.name}</span>
        <span className="kb-count">{pack.problems.length} 题</span>
        <span className="kb-card-toggle">{expanded ? '收起' : '展开'}</span>
      </button>
      <div className="kb-detail" id={detailId} hidden={!expanded}>
        <p className="kb-description">
          {pack.description === '' ? '（无描述）' : pack.description}
        </p>
        {summary.difficulty !== null && (
          <p className="kb-pack-summary">
            {`难度中位 ${summary.difficulty.median}（四分位 ${summary.difficulty.p25}–${summary.difficulty.p75}，跨度 ${summary.difficulty.min}–${summary.difficulty.max}，${summary.difficulty.platform} 刻度）`}
          </p>
        )}
        {summary.topics.length > 0 && (
          <p className="kb-pack-summary">
            {`知识点：${summary.topics.map((topic) => `${topic.name} ${topic.count}`).join('、')}`}
          </p>
        )}
        <TagList tags={pack.tags} />
        <ul className="kb-problems">
          {pack.problems.map((problem) => (
            <PackProblemRow key={`${problem.platform}-${problem.id}`} problem={problem} />
          ))}
        </ul>
      </div>
    </li>
  )
}

/**
 * 知识库只读面板。
 *
 * 知识库是应用自带常量，不需要 `useLiveQuery`：内容不随本地数据变化。
 * 这里没有任何编辑入口——改知识库只能改 `docs/kb/` 下的 markdown 文档并重新构建。
 */
export function KnowledgePanel() {
  const titleId = useId()

  return (
    <section className="kb-panel" aria-labelledby={titleId}>
      <h2 id={titleId}>教练知识库</h2>

      <p className="kb-note">
        随应用分发的只读知识。分析时技巧全文进入 prompt；题单只注入摘要（难度分布与知识点构成），并按你的 AC 难度带展开最多 3 个题单的题目清单——题目名与逐题难度不入 prompt。
      </p>

      <p className="kb-meta">
        版本 <code className="kb-version">{KB_VERSION.slice(0, 8)}</code>
        <span className="kb-meta-sub">
          {` · 技巧 ${knowledgeBase.tips.length} 条 · 题单 ${knowledgeBase.packs.length} 个 · 只读`}
        </span>
      </p>

      <h3 className="kb-section-title">技巧</h3>
      <ul className="kb-grid">
        {knowledgeBase.tips.map((tip) => (
          <TipCard key={tip.id} tip={tip} />
        ))}
      </ul>

      <h3 className="kb-section-title">题单数据包</h3>
      <ul className="kb-grid">
        {knowledgeBase.packs.map((pack) => (
          <PackCard key={pack.id} pack={pack} />
        ))}
      </ul>
    </section>
  )
}

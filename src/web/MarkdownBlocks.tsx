import { parseInlineSpans, parseMarkdownBlocks } from './markdown-blocks';

/**
 * markdown 块渲染：知识库技巧正文与咨询回复共用。
 *
 * 解析逻辑在 `markdown-blocks.ts`（纯函数、零依赖），这里只负责把块映射成元素。
 * `prefix` 决定类名前缀：知识库用 `kb`，咨询用 `consult`——两者版式需求接近，
 * 但不该互相牵制样式。
 */

function InlineText({ text, prefix }: { text: string; prefix: string }) {
	return (
		<>
			{parseInlineSpans(text).map((span, index) => (
				span.code
					? <code key={`${index}-code`} className={`${prefix}-inline-code`}>{span.text}</code>
					: <span key={`${index}-text`}>{span.text}</span>
			))}
		</>
	);
}

export function MarkdownBlocks({
	text,
	prefix,
}: {
	text: string;
	prefix: 'kb' | 'consult';
}) {
	return (
		<div className={`${prefix}-body`}>
			{parseMarkdownBlocks(text).map((block, index) => {
				const key = `${index}-${block.type}`;

				if (block.type === 'code') {
					return (
						<pre key={key} className={`${prefix}-code`}>
							<code>{block.code}</code>
						</pre>
					);
				}

				if (block.type === 'heading') {
					const Heading = block.level === 2 ? 'h4' : 'h5';

					return (
						<Heading key={key} className={`${prefix}-subheading`}>
							<InlineText text={block.text} prefix={prefix} />
						</Heading>
					);
				}

				if (block.type === 'list') {
					const items = block.items.map((item, itemIndex) => (
						<li key={`${itemIndex}-${item}`}>
							<InlineText text={item} prefix={prefix} />
						</li>
					))

					return block.ordered
						? <ol key={key} className={`${prefix}-list`}>{items}</ol>
						: <ul key={key} className={`${prefix}-list`}>{items}</ul>
				}

				return (
					<p key={key} className={`${prefix}-paragraph`}>
						<InlineText text={block.text} prefix={prefix} />
					</p>
				)
			})}
		</div>
	)
}

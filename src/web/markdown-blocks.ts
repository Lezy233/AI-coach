/**
 * 极简 markdown 块解析：只服务于知识库面板的正文展示。
 *
 * 不引入 markdown 库（零依赖约束），也不追求 spec 完整——只支持技巧文档里
 * 实际会写到的四种块：段落、`##`/`###` 标题、有序/无序列表、围栏代码块，
 * 以及行内 `code`。表格、引用、嵌套列表等一律按普通段落呈现，
 * 宁可少渲染，也不要引入半个 markdown 解析器。
 *
 * 纯函数，零 I/O，便于直接对字符串写测试。
 */

export type MarkdownBlock =
	| { type: 'paragraph'; text: string }
	| { type: 'heading'; level: 2 | 3; text: string }
	| { type: 'list'; ordered: boolean; items: string[] }
	| { type: 'code'; language: string; code: string };

export type InlineSpan = { code: boolean; text: string };

const FENCE = /^```(.*)$/;
const HEADING = /^(#{2,3})\s+(.+)$/;
const UNORDERED_ITEM = /^[-*]\s+(.+)$/;
const ORDERED_ITEM = /^\d+[.)]\s+(.+)$/;

function matchListItem(line: string): { ordered: boolean; text: string } | null {
	const ordered = ORDERED_ITEM.exec(line);

	if (ordered !== null) {
		return { ordered: true, text: ordered[1].trim() };
	}

	const unordered = UNORDERED_ITEM.exec(line);

	if (unordered !== null) {
		return { ordered: false, text: unordered[1].trim() };
	}

	return null;
}

export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
	const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
	const blocks: MarkdownBlock[] = [];
	let index = 0;

	while (index < lines.length) {
		const line = lines[index];

		if (line.trim() === '') {
			index += 1;
			continue;
		}

		const fence = FENCE.exec(line.trim());

		if (fence !== null) {
			const language = fence[1].trim();
			const code: string[] = [];
			index += 1;

			while (index < lines.length && lines[index].trim() !== '```') {
				code.push(lines[index]);
				index += 1;
			}

			// 未闭合的围栏也照常收尾：内容已全部收进代码块，循环自然结束
			index += 1;
			blocks.push({ type: 'code', language, code: code.join('\n') });
			continue;
		}

		const heading = HEADING.exec(line);

		if (heading !== null) {
			blocks.push({
				type: 'heading',
				level: heading[1].length === 2 ? 2 : 3,
				text: heading[2].trim(),
			});
			index += 1;
			continue;
		}

		const item = matchListItem(line);

		if (item !== null) {
			const items: string[] = [];
			let cursor = index;

			// 只收同一类型的连续列表项，列表换类型即视为新块
			for (;;) {
				const current = cursor < lines.length ? matchListItem(lines[cursor]) : null;

				if (current === null || current.ordered !== item.ordered) {
					break;
				}

				items.push(current.text);
				cursor += 1;
			}

			blocks.push({ type: 'list', ordered: item.ordered, items });
			index = cursor;
			continue;
		}

		const paragraph: string[] = [];

		while (index < lines.length) {
			const current = lines[index];

			if (
				current.trim() === ''
				|| FENCE.test(current.trim())
				|| HEADING.test(current)
				|| matchListItem(current) !== null
			) {
				break;
			}

			paragraph.push(current.trim());
			index += 1;
		}

		blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
	}

	return blocks;
}

/**
 * 行内代码切分：奇数个反引号视为未闭合，最后一段连同反引号退回普通文本，
 * 避免把作者的笔误渲染成一段代码。
 */
export function parseInlineSpans(text: string): InlineSpan[] {
	const parts = text.split('`');
	const unclosed = parts.length % 2 === 0;
	const spans: InlineSpan[] = parts.map((part, index) => ({
		code: index % 2 === 1,
		text: part,
	}));

	if (unclosed) {
		const last = spans[spans.length - 1];

		spans[spans.length - 1] = { code: false, text: `\`${last.text}` };
	}

	return spans.filter((span) => span.text !== '');
}

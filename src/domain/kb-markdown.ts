import { parseKbPack, parseKbTip, type KbPack, type KbTip } from './kb';

/**
 * 知识库文档的 markdown 格式（技巧与题单共用一套元信息语法）。
 *
 * 用 markdown 而不是 JSON，是为了让知识库能像文档一样写、像文档一样审阅：
 * 仓库里的 `docs/kb/**` 直接渲染就是可读的页面，构建时再被解析成领域对象注入 prompt。
 *
 * 技巧文档（`docs/kb/tips/*.md`）：
 *
 * ```md
 * # 技巧标题
 *
 * - id: tip-fast-io
 * - tag: C++, 常数优化
 *
 * 正文，可含段落、列表与代码块，直到文件结尾。
 * ```
 *
 * 题单文档（`docs/kb/packs/*.md`）：
 *
 * ```md
 * # 洛谷入门五题
 *
 * - id: pack-luogu-intro
 * - description: 一句话说明这个题单适合谁、练什么。
 * - tag: 入门, 洛谷, 顺序结构
 *
 * ## 题目
 *
 * | 平台 | 题号 | 题目 | 难度 | 知识点 |
 * | --- | --- | --- | --- | --- |
 * | Luogu | P1001 | A+B Problem | 1 | 顺序结构, 输入输出 |
 * ```
 *
 * 共同规则：
 * - 一级标题是条目标题，必须唯一且位于最前；
 * - `- key: value` 是元信息，`id` 与 `tag` 必填；
 * - 多值字段用中英文逗号或顿号分隔。
 *
 * 题单额外要求：`## 题目` 下必须是一张表头固定的表格，难度留空即 `null`，
 * 且元信息之后不允许出现散文行（避免写错小节名却被静默忽略）。
 *
 * 本模块是纯函数，零 I/O：文件读取交给 `src/kb/index.ts`，便于直接对字符串写测试。
 */

const HEADING_1 = /^#\s+(.+)$/;
const HEADING_2 = /^##\s+(.+)$/;
const BULLET = /^[-*]\s+(.+)$/;
const TABLE_ROW = /^\|(.+)\|$/;
const SEPARATOR_CELL = /^:?-{3,}:?$/;
const MULTI_VALUE_SEPARATOR = /[,，、]/;
const KEY_VALUE_SEPARATOR = /[:：]/;

const PACK_METADATA_KEYS = ['id', 'description', 'tag'] as const;
const TIP_METADATA_KEYS = ['id', 'tag'] as const;
const TABLE_COLUMNS = ['平台', '题号', '题目', '难度', '知识点'] as const;
const PROBLEMS_SECTION = '题目';

type DocumentKind = '知识包文档' | '技巧文档';
type MetadataEntry = { value: string; line: number };
type MetadataBlock = {
	metadata: Map<string, MetadataEntry>;
	/** 元信息块之后的第一行下标 */
	nextIndex: number;
};

function fail(kind: DocumentKind, source: string, line: number, message: string): never {
	const where = line > 0 ? `第 ${line} 行：` : '';

	throw new Error(`${kind} ${source} ${where}${message}`);
}

function splitLines(markdown: string): string[] {
	// 逐行下标与原始行号对齐：lineNo = index + 1
	return markdown.replace(/^\uFEFF/, '').split(/\r?\n/);
}

function skipBlankLines(lines: readonly string[], startIndex: number): number {
	let index = startIndex;

	while (index < lines.length && lines[index].trim() === '') {
		index += 1;
	}

	return index;
}

function splitValues(raw: string): string[] {
	return raw
		.split(MULTI_VALUE_SEPARATOR)
		.map((item) => item.trim())
		.filter((item) => item !== '');
}

function readTitle(
	lines: readonly string[],
	source: string,
	kind: DocumentKind,
): { title: string; nextIndex: number } {
	const start = skipBlankLines(lines, 0);

	if (start >= lines.length) {
		fail(kind, source, 0, '文档是空的');
	}

	const match = HEADING_1.exec(lines[start]);

	if (match === null) {
		fail(kind, source, start + 1, '文档必须以一级标题「# 标题」开头');
	}

	const title = match[1].trim();

	if (title === '') {
		fail(kind, source, start + 1, '一级标题不能为空');
	}

	return { title, nextIndex: start + 1 };
}

/**
 * 读取 `- 键: 值` 元信息块。
 *
 * `strict` 为 true 时（题单），遇到非列表行直接报错——题单的正文是固定表格，
 * 一旦出现散文说明多半是小节名写错；为 false 时（技巧），非列表行即正文起点。
 */
function readMetadataBlock(
	lines: readonly string[],
	startIndex: number,
	source: string,
	kind: DocumentKind,
	keys: readonly string[],
	strict: boolean,
): MetadataBlock {
	const metadata = new Map<string, MetadataEntry>();
	let index = skipBlankLines(lines, startIndex);

	while (index < lines.length && !HEADING_2.test(lines[index])) {
		const line = lines[index];
		const bullet = BULLET.exec(line);

		if (bullet === null) {
			if (!strict) {
				break;
			}

			fail(kind, source, index + 1, `无法识别的元信息行：「${line.trim()}」`);
		}

		const body = bullet[1];
		const separator = body.search(KEY_VALUE_SEPARATOR);

		if (separator <= 0) {
			fail(kind, source, index + 1, `元信息必须是「- 键: 值」形式：「${line.trim()}」`);
		}

		const key = body.slice(0, separator).trim();
		const value = body.slice(separator + 1).trim();

		if (!keys.includes(key)) {
			fail(
				kind,
				source,
				index + 1,
				`未知元信息字段「${key}」，可用字段：${keys.join('、')}`,
			);
		}

		if (metadata.has(key)) {
			fail(kind, source, index + 1, `元信息字段「${key}」重复`);
		}

		if (value === '') {
			fail(kind, source, index + 1, `元信息字段「${key}」不能为空`);
		}

		metadata.set(key, { value, line: index + 1 });
		index = skipBlankLines(lines, index + 1);
	}

	return { metadata, nextIndex: index };
}

function readMetadata(
	metadata: ReadonlyMap<string, MetadataEntry>,
	key: string,
	source: string,
	kind: DocumentKind,
): string {
	const entry = metadata.get(key);

	if (entry === undefined) {
		fail(kind, source, 0, `缺少元信息「- ${key}: ...」`);
	}

	return entry.value;
}

function readTags(
	metadata: ReadonlyMap<string, MetadataEntry>,
	source: string,
	kind: DocumentKind,
): string[] {
	const tags = splitValues(readMetadata(metadata, 'tag', source, kind));

	if (tags.length === 0) {
		fail(kind, source, metadata.get('tag')?.line ?? 0, '元信息「tag」至少需要一个标签');
	}

	return tags;
}

function parseDifficulty(raw: string, source: string, line: number): number | null {
	if (raw === '') {
		return null;
	}

	if (!/^-?\d+$/.test(raw)) {
		fail('知识包文档', source, line, `难度必须是整数或留空，当前为「${raw}」`);
	}

	return Number.parseInt(raw, 10);
}

/**
 * 解析一份技巧文档。
 *
 * 一级标题是标题，`- 键: 值` 是元信息，其后的全部内容（含空行）是正文。
 * `source` 只用于报错定位（通常是仓库内相对路径），不参与解析。
 */
export function parseTipMarkdown(markdown: string, source = '未命名文档'): KbTip {
	if (typeof markdown !== 'string') {
		throw new TypeError('parseTipMarkdown 需要字符串输入');
	}

	const kind: DocumentKind = '技巧文档';
	const lines = splitLines(markdown);
	const { title, nextIndex } = readTitle(lines, source, kind);
	const { metadata, nextIndex: bodyStart } = readMetadataBlock(
		lines,
		nextIndex,
		source,
		kind,
		TIP_METADATA_KEYS,
		false,
	);

	const body = lines.slice(bodyStart).join('\n').trim();

	if (body === '') {
		fail(kind, source, bodyStart + 1, '技巧正文不能为空：元信息之后需要正文');
	}

	// 字段级校验交给 kb.ts 的守卫，报错口径与题单文档保持一致
	return parseKbTip(
		{
			id: readMetadata(metadata, 'id', source, kind),
			title,
			body,
			tags: readTags(metadata, source, kind),
		},
		source,
	);
}

/**
 * 解析一份题单包文档。
 *
 * `source` 只用于报错定位（通常是仓库内相对路径），不参与解析。
 */
export function parsePackMarkdown(markdown: string, source = '未命名文档'): KbPack {
	if (typeof markdown !== 'string') {
		throw new TypeError('parsePackMarkdown 需要字符串输入');
	}

	const kind: DocumentKind = '知识包文档';
	const lines = splitLines(markdown);
	const { title: name, nextIndex } = readTitle(lines, source, kind);
	const { metadata, nextIndex: sectionStart } = readMetadataBlock(
		lines,
		nextIndex,
		source,
		kind,
		PACK_METADATA_KEYS,
		true,
	);

	if (sectionStart >= lines.length) {
		fail(kind, source, 0, `缺少「## ${PROBLEMS_SECTION}」小节`);
	}

	const sectionMatch = HEADING_2.exec(lines[sectionStart]);
	const section = sectionMatch === null ? '' : sectionMatch[1].trim();

	if (section !== PROBLEMS_SECTION) {
		fail(
			kind,
			source,
			sectionStart + 1,
			`未知小节「## ${section}」，只支持「## ${PROBLEMS_SECTION}」`,
		);
	}

	const problems: unknown[] = [];
	let headerSeen = false;
	let index = sectionStart + 1;

	while (index < lines.length) {
		const line = lines[index];
		index += 1;

		if (line.trim() === '') {
			continue;
		}

		const row = TABLE_ROW.exec(line.trim());

		if (row === null) {
			fail(kind, source, index, `表格行必须以 | 开头并结尾：「${line.trim()}」`);
		}

		const cells = row[1].split('|').map((cell) => cell.trim());

		if (!headerSeen) {
			const matchesHeader = cells.length === TABLE_COLUMNS.length
				&& cells.every((cell, position) => cell === TABLE_COLUMNS[position]);

			if (!matchesHeader) {
				fail(
					kind,
					source,
					index,
					`表头必须是「| ${TABLE_COLUMNS.join(' | ')} |」`,
				);
			}

			headerSeen = true;
			continue;
		}

		if (cells.every((cell) => SEPARATOR_CELL.test(cell))) {
			continue;
		}

		if (cells.length !== TABLE_COLUMNS.length) {
			fail(
				kind,
				source,
				index,
				`表格列数应为 ${TABLE_COLUMNS.length}，当前为 ${cells.length}`,
			);
		}

		problems.push({
			platform: cells[0],
			id: cells[1],
			name: cells[2],
			difficulty: parseDifficulty(cells[3], source, index),
			topics: splitValues(cells[4]),
		});
	}

	if (!headerSeen) {
		fail(kind, source, 0, `「## ${PROBLEMS_SECTION}」小节缺少题目表格`);
	}

	if (problems.length === 0) {
		fail(kind, source, 0, '题目表格没有任何题目行');
	}

	return parseKbPack(
		{
			id: readMetadata(metadata, 'id', source, kind),
			name,
			description: metadata.get('description')?.value ?? '',
			tags: readTags(metadata, source, kind),
			problems,
		},
		source,
	);
}

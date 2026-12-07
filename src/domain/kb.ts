import { isPlatform, type Platform } from './platform';
import { countDifficultyLevels, difficultyQuantile, type DifficultyLevelCount } from './difficulty';
import type { Problem } from './problem';

/**
 * 教练知识库：应用自带的静态参考资料。
 *
 * 两种形态：
 * - `KbTip`：文档形态的技巧条目（标题 + 正文 + 标签），注入 prompt 时全文展开；
 * - `KbPack`：结构化题单数据包（题目 + 知识点标注），注入 prompt 时只给
 *   platform/id/topics 映射，题目名与难度不进 prompt，避免模型把题单当成
 *   「用户已经做过的题」或据此编造难度。
 *
 * 知识库随仓库分发、运行时只读，属于**应用自带数据**而非用户数据，
 * 因此不进备份包、不落 IndexedDB；它通过 `computeKbVersion` 的哈希进入分析指纹，
 * 内容一变指纹就变，旧分析结果自然失效。
 */

export type KbTip = {
	id: string;
	title: string;
	body: string;
	tags: string[];
};

export type KbPackProblem = Problem & {
	/** 该题覆盖的知识点，供教练按薄弱点匹配题单 */
	topics: string[];
};

export type KbPack = {
	id: string;
	name: string;
	description: string;
	tags: string[];
	problems: KbPackProblem[];
};

export type KnowledgeBase = {
	tips: KbTip[];
	packs: KbPack[];
};

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRecord(value: unknown, path: string): UnknownRecord {
	if (!isRecord(value)) {
		throw new Error(`知识库的${path}必须是对象`);
	}

	return value;
}

/** 错误信息里的条目标识：能读到 id 就带上，读不到就退回路径下标 */
function describeEntry(record: UnknownRecord, path: string): string {
	const id = record.id;

	return typeof id === 'string' && id.trim() !== '' ? `${path}（id="${id}"）` : path;
}

function readArray(value: unknown, path: string): unknown[] {
	if (!Array.isArray(value)) {
		throw new Error(`知识库的${path}必须是数组`);
	}

	return value;
}

/** 短字段一律 trim；空白串视为非法，避免出现「有键无值」的条目 */
function readText(
	record: UnknownRecord,
	key: string,
	path: string,
	allowEmpty = false,
): string {
	const value = record[key];

	if (typeof value !== 'string') {
		throw new Error(`知识库的${path}.${key}必须是字符串`);
	}

	if (!allowEmpty && value.trim() === '') {
		throw new Error(`知识库的${path}.${key}不能是空白`);
	}

	return allowEmpty && value === '' ? '' : value.trim();
}

function readTags(record: UnknownRecord, key: string, path: string): string[] {
	const value = readArray(record[key], `${path}.${key}`);

	return value.map((item, index) => {
		if (typeof item !== 'string' || item.trim() === '') {
			throw new Error(`知识库的${path}.${key}[${index}]必须是非空字符串`);
		}

		return item.trim();
	});
}

function parsePackProblem(value: unknown, path: string): KbPackProblem {
	const record = readRecord(value, path);
	const label = describeEntry(record, path);

	if (!isPlatform(record.platform)) {
		throw new Error(`知识库的${label}.platform不是合法平台：${String(record.platform)}`);
	}

	const difficulty = record.difficulty;

	if (difficulty !== null && (typeof difficulty !== 'number' || !Number.isInteger(difficulty))) {
		throw new Error(`知识库的${label}.difficulty必须是整数或 null`);
	}

	return {
		platform: record.platform,
		id: readText(record, 'id', label),
		name: readText(record, 'name', label, true),
		difficulty,
		topics: readTags(record, 'topics', label),
	};
}

function parseTip(value: unknown, path: string): KbTip {
	const record = readRecord(value, path);
	const label = describeEntry(record, path);

	return {
		id: readText(record, 'id', label),
		title: readText(record, 'title', label),
		body: readText(record, 'body', label),
		tags: readTags(record, 'tags', label),
	};
}

function parsePack(value: unknown, path: string): KbPack {
	const record = readRecord(value, path);
	const label = describeEntry(record, path);
	const problems = readArray(record.problems, `${label}.problems`).map((item, index) => (
		parsePackProblem(item, `${label}.problems[${index}]`)
	));

	const seenProblems = new Set<string>();

	for (const problem of problems) {
		const key = `${problem.platform}\u0000${problem.id}`;

		if (seenProblems.has(key)) {
			throw new Error(`知识库的${label}重复收录题目 ${problem.platform}/${problem.id}`);
		}

		seenProblems.add(key);
	}

	return {
		id: readText(record, 'id', label),
		name: readText(record, 'name', label),
		description: readText(record, 'description', label, true),
		tags: readTags(record, 'tags', label),
		problems,
	};
}

/**
 * 单包收窄入口：markdown 文档解析器复用同一套字段校验，
 * 保证「文档写坏」和「JSON 写坏」报错口径一致。
 */
export function parseKbPack(value: unknown, path: string): KbPack {
	return parsePack(value, path);
}

/** 单条技巧的收窄入口，供 markdown 文档解析器复用同一套字段校验。 */
export function parseKbTip(value: unknown, path: string): KbTip {
	return parseTip(value, path);
}

/**
 * 重复 id 会让「按 id 排序」失去确定性，进而让版本哈希不稳定，因此直接报错。
 */
function assertUniqueIds(items: readonly { id: string }[], kind: string): void {
	const seen = new Set<string>();

	for (const { id } of items) {
		if (seen.has(id)) {
			throw new Error(`知识库的${kind}存在重复 id "${id}"`);
		}

		seen.add(id);
	}
}

/**
 * 收窄入口：`unknown` 进门，逐字段守卫，非法值直接抛错（不静默丢弃）。
 * 报错信息带条目路径与 id，数据写错时能直接定位到具体条目。
 */
export function parseKnowledgeBase(raw: unknown): KnowledgeBase {
	const root = readRecord(raw, '根对象');

	const tips = readArray(root.tips, 'tips').map((item, index) => parseTip(item, `tips[${index}]`));
	const packs = readArray(root.packs, 'packs').map((item, index) => parsePack(item, `packs[${index}]`));

	assertUniqueIds(tips, 'tips');
	assertUniqueIds(packs, 'packs');

	return { tips, packs };
}

/**
 * 规范化 JSON：条目按 id 排序，字段顺序显式写死（不依赖对象展开的隐式顺序）。
 *
 * 题单内题目的顺序**参与**哈希：题单的推荐顺序本身是内容的一部分，
 * 打乱它就应当被视为另一份知识库。
 */
function canonicalize(knowledgeBase: KnowledgeBase): string {
	const compareId = (left: string, right: string): number => {
		// 不用 localeCompare：排序结果不能随运行环境的 locale 变化
		if (left === right) {
			return 0;
		}

		return left < right ? -1 : 1;
	};

	const tips = [...knowledgeBase.tips]
		.sort((left, right) => compareId(left.id, right.id))
		.map((tip) => ({
			id: tip.id,
			title: tip.title,
			body: tip.body,
			tags: [...tip.tags],
		}));

	const packs = [...knowledgeBase.packs]
		.sort((left, right) => compareId(left.id, right.id))
		.map((pack) => ({
			id: pack.id,
			name: pack.name,
			description: pack.description,
			tags: [...pack.tags],
			problems: pack.problems.map((problem) => ({
				platform: problem.platform,
				id: problem.id,
				name: problem.name,
				difficulty: problem.difficulty,
				topics: [...problem.topics],
			})),
		}));

	return JSON.stringify({ tips, packs });
}

/**
 * FNV-1a 64 位。按 UTF-8 字节哈希，中文正文不会被截断成同一个 charCode 低位；
 * 定长 16 位十六进制输出，便于直接截取前 8 位做展示。
 */
function fnv1a64(input: string): string {
	let hash = 0xcbf29ce484222325n;

	for (const byte of new TextEncoder().encode(input)) {
		hash ^= BigInt(byte);
		hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
	}

	return hash.toString(16).padStart(16, '0');
}

/**
 * 知识库内容哈希：任何条目内容变化都会改变结果，条目书写顺序不影响。
 */
export function computeKbVersion(knowledgeBase: KnowledgeBase): string {
	return fnv1a64(canonicalize(knowledgeBase));
}

export type PackDifficultySummary = {
	/** 难度口径所属平台：只有同平台题目的难度才能放在一起算 */
	platform: Platform;
	levels: DifficultyLevelCount[];
	total: number;
	min: number;
	max: number;
	p25: number;
	median: number;
	p75: number;
};

export type KbPackSummary = {
	/** 无难度数据或平台混杂时为 `null`——不同平台难度不可混算 */
	difficulty: PackDifficultySummary | null;
	/** 知识点及题数，按题数降序、名称升序 */
	topics: { name: string; count: number }[];
};

/**
 * 题单摘要：从题目表**派生**，不写进 markdown。
 *
 * 手写「以绿题为主」这类描述会随后续换题漂移，也无法测试；派生值永远与表格一致，
 * 且文档格式、解析器与 `KB_VERSION` 都不受影响（摘要不参与内容哈希）。
 *
 * 只说难度分布与知识点构成，不给「这套题适合什么段位」的判断——
 * 段位换算依赖平台口径，应由 prompt 侧与用户自己的 AC 难度分布对照得出。
 */
export function summarizePack(pack: KbPack, topicLimit = 8): KbPackSummary {
	const rated: { platform: Platform; difficulty: number }[] = [];

	for (const problem of pack.problems) {
		if (problem.difficulty !== null) {
			rated.push({ platform: problem.platform, difficulty: problem.difficulty });
		}
	}

	const platforms = new Set(rated.map((item) => item.platform));
	const levels = countDifficultyLevels(rated.map((item) => item.difficulty));

	const difficulty: PackDifficultySummary | null = rated.length === 0 || platforms.size !== 1
		? null
		: {
			platform: rated[0].platform,
			levels,
			total: rated.length,
			min: levels[0].level,
			max: levels[levels.length - 1].level,
			p25: difficultyQuantile(levels, 0.25),
			median: difficultyQuantile(levels, 0.5),
			p75: difficultyQuantile(levels, 0.75),
		};

	const topicCounts = new Map<string, number>();

	for (const problem of pack.problems) {
		for (const topic of problem.topics) {
			topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
		}
	}

	const topics = [...topicCounts.entries()]
		.map(([name, count]) => ({ name, count }))
		// 题数相同时按名称定序，保证同一份知识库每次渲染顺序一致
		.sort((left, right) => (
			right.count - left.count
			|| (left.name < right.name ? -1 : left.name > right.name ? 1 : 0)
		))
		.slice(0, topicLimit);

	return { difficulty, topics };
}


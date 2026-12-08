import type { ConsultGap } from './consult';
import type { KnowledgeBase } from './kb';

/**
 * 知识库扩容清单：把咨询记录里模型标记的 `gaps`（知识库未覆盖的知识点）
 * 汇总成一份「接下来该补什么」的清单。
 *
 * 这份清单**完全派生，不落库**：它只依赖两样东西——本机的咨询记录与当前知识库。
 * 存一份副本只会带来「清单说缺、知识库其实已经补上」的不一致；
 * 派生则天然保证：知识库补完、构建进应用后，对应条目自动从「待补充」移入「已覆盖」。
 *
 * 两个口径值得说明：
 *
 * 1. **聚簇靠规范化**：模型每次给的写法都不一样（「线段树懒标记」/「线段树的懒标记」/
 *    「线段树 懒标记」），不归一就会把同一个缺口拆成好几条。规范化只做大小写、
 *    全半角、空白与标点的归一，保留 `+` `=` 这类符号——它们是「C++」与「C」的区别所在。
 * 2. **覆盖判定只看「知识库词条是否包含缺口」**：相等或更宽就算已覆盖，缺口更具体则保留。
 *    反向包含不成立——题单里有「线段树」的题，不等于知识库讲过「线段树懒标记」。
 */

export type ConsultGapRecord = {
	createdAt: Date;
	question: string;
	gaps: readonly ConsultGap[];
};

/** 清单条目命中的知识库条目 */
export type KbGapCoverage = {
	id: string;
	kind: 'tip' | 'pack';
	/** 命中条目的标题（技巧标题 / 题单名） */
	label: string;
	/** 命中的具体标签或知识点原文 */
	term: string;
};

export type KbGapEntry = {
	/** 展示用主题：最早出现的那次写法，保持用户看得懂的原样 */
	topic: string;
	/** 聚簇键：规范化后的主题 */
	key: string;
	/** 模型一共提到过多少次（同一轮里重复提到算多次） */
	occurrences: number;
	firstSeenAt: Date;
	lastSeenAt: Date;
	/** 相关提问，去重后按时间升序，最多 `SAMPLE_LIMIT` 条 */
	questions: string[];
	/** 模型给出的理由，去重后按时间升序，最多 `SAMPLE_LIMIT` 条 */
	reasons: string[];
	/** 同一缺口的其它写法（不含 `topic`） */
	variants: string[];
	/** 已被知识库覆盖时给出命中项，否则为 null */
	coverage: KbGapCoverage | null;
};

/** 已覆盖的条目：`coverage` 一定非 null，导出时不必再判空 */
export type CoveredKbGapEntry = KbGapEntry & { coverage: KbGapCoverage };

export type KbGapReport = {
	/** 待补充，按优先级排序 */
	pending: KbGapEntry[];
	/** 已被现有知识库覆盖，无需处理 */
	covered: CoveredKbGapEntry[];
	/** 参与统计的咨询轮数 */
	turnsScanned: number;
	/** 扫描到的 gap 总条数（含被归一到同一簇的重复项） */
	mentions: number;
};

/** 每个缺口最多保留多少条提问与理由样本 */
export const SAMPLE_LIMIT = 3;

/** 短于这个长度的词不参与「互相包含」的覆盖判定，否则「树」会命中一切 */
const MIN_TERM_LENGTH = 2;

/**
 * 主题规范化：全角转半角、大小写归一、去掉全部空白与标点。
 *
 * 标点只去 `\p{P}`（标点），保留 `\p{S}`（符号）——`C++`、`>=` 这类符号是主题的一部分。
 */
export function normalizeGapTopic(topic: string): string {
	return topic
		.normalize('NFKC')
		.toLowerCase()
		.replace(/[\p{P}\s]+/gu, '');
}

function isWordChar(char: string): boolean {
	return char >= 'a' && char <= 'z' || char >= '0' && char <= '9';
}

/**
 * 缺口是否被某个知识库词条覆盖。
 *
 * 判定是**单向**的：词条与缺口相等，或词条比缺口更宽（词条包含缺口）才算覆盖。
 * 反过来不成立——「线段树懒标记」比知识库里的「线段树」更具体，题单里有线段树的题
 * 不代表知识库讲过懒标记，把它判成已覆盖会让人漏补真正的缺口。
 *
 * 包含判定要求缺口长度 ≥ 2，且纯英文短词必须落在词边界上：
 * 否则 `图` 会命中一切带「图」的条目，`dp` 会命中 `dprate`。
 */
function matchesTerm(gapKey: string, termKey: string): boolean {
	if (gapKey === '' || termKey === '') {
		return false;
	}

	if (gapKey === termKey) {
		return true;
	}

	if (gapKey.length < MIN_TERM_LENGTH || !termKey.includes(gapKey)) {
		return false;
	}

	if (!/^[a-z0-9]+$/.test(gapKey)) {
		return true;
	}

	const start = termKey.indexOf(gapKey);
	const before = start === 0 ? '' : termKey[start - 1];
	const after = start + gapKey.length >= termKey.length ? '' : termKey[start + gapKey.length];

	return !isWordChar(before) && !isWordChar(after);
}

type CoverageTerm = {
	key: string;
	id: string;
	kind: 'tip' | 'pack';
	label: string;
	term: string;
};

/**
 * 覆盖判定用的词表：技巧的标题与标签、题单的名与标签、以及题单里每道题的知识点。
 *
 * 不收技巧正文：正文是长段落，子串命中几乎必然是误报，判成「已覆盖」会让人漏补。
 */
function collectCoverageTerms(knowledgeBase: KnowledgeBase): CoverageTerm[] {
	const terms: CoverageTerm[] = [];
	const seen = new Set<string>();

	const push = (id: string, kind: 'tip' | 'pack', label: string, term: string) => {
		const key = normalizeGapTopic(term);

		if (key === '') {
			return;
		}

		const dedupeKey = `${kind}\u0000${id}\u0000${key}`;

		if (seen.has(dedupeKey)) {
			return;
		}

		seen.add(dedupeKey);
		terms.push({ key, id, kind, label, term });
	};

	for (const tip of knowledgeBase.tips) {
		push(tip.id, 'tip', tip.title, tip.title);

		for (const tag of tip.tags) {
			push(tip.id, 'tip', tip.title, tag);
		}
	}

	for (const pack of knowledgeBase.packs) {
		push(pack.id, 'pack', pack.name, pack.name);

		for (const tag of pack.tags) {
			push(pack.id, 'pack', pack.name, tag);
		}

		for (const problem of pack.problems) {
			for (const topic of problem.topics) {
				push(pack.id, 'pack', pack.name, topic);
			}
		}
	}

	return terms;
}

/**
 * 找命中项：先找精确相等的词条，找不到再退到「更宽的词条」。
 *
 * 精确优先是必要的：`线段树` 同时是题单名「线段树专题」的子串与某道题的知识点，
 * 只有精确优先才能稳定地指向真正对应的那一条。
 */
function findCoverage(key: string, terms: readonly CoverageTerm[]): KbGapCoverage | null {
	for (const term of terms) {
		if (term.key === key) {
			return { id: term.id, kind: term.kind, label: term.label, term: term.term };
		}
	}

	for (const term of terms) {
		if (matchesTerm(key, term.key)) {
			return { id: term.id, kind: term.kind, label: term.label, term: term.term };
		}
	}

	return null;
}

type Cluster = {
	key: string;
	topic: string;
	occurrences: number;
	firstSeenAt: Date;
	lastSeenAt: Date;
	questions: string[];
	questionKeys: Set<string>;
	reasons: string[];
	reasonKeys: Set<string>;
	variants: Set<string>;
};

function pushSample(
	samples: string[],
	seen: Set<string>,
	value: string,
): void {
	const trimmed = value.trim();

	if (trimmed === '' || samples.length >= SAMPLE_LIMIT) {
		return;
	}

	const key = trimmed.replace(/\s+/g, ' ');

	if (seen.has(key)) {
		return;
	}

	seen.add(key);
	samples.push(trimmed);
}

function byPriority(left: KbGapEntry, right: KbGapEntry): number {
	return (
		right.occurrences - left.occurrences
		|| right.lastSeenAt.getTime() - left.lastSeenAt.getTime()
		|| (left.key < right.key ? -1 : left.key > right.key ? 1 : 0)
	);
}

/**
 * 汇总扩容清单。
 *
 * 记录先按时间升序排好再扫：这样「最早出现的写法」「最早的样本」都是确定的，
 * 不依赖调用方传入的顺序（备份导入会让顺序变得不可靠）。
 */
export function collectKbGaps(
	records: readonly ConsultGapRecord[],
	knowledgeBase: KnowledgeBase,
): KbGapReport {
	const ordered = [...records].sort((left, right) => (
		left.createdAt.getTime() - right.createdAt.getTime()
	));
	const clusters = new Map<string, Cluster>();
	let mentions = 0;

	for (const record of ordered) {
		for (const gap of record.gaps) {
			const key = normalizeGapTopic(gap.topic);

			if (key === '') {
				continue;
			}

			mentions += 1;

			let cluster = clusters.get(key);

			if (cluster === undefined) {
				cluster = {
					key,
					topic: gap.topic.trim(),
					occurrences: 0,
					firstSeenAt: record.createdAt,
					lastSeenAt: record.createdAt,
					questions: [],
					questionKeys: new Set<string>(),
					reasons: [],
					reasonKeys: new Set<string>(),
					variants: new Set<string>(),
				};
				clusters.set(key, cluster);
			} else if (gap.topic.trim() !== cluster.topic) {
				cluster.variants.add(gap.topic.trim());
			}

			cluster.occurrences += 1;

			if (record.createdAt.getTime() < cluster.firstSeenAt.getTime()) {
				cluster.firstSeenAt = record.createdAt;
			}

			if (record.createdAt.getTime() > cluster.lastSeenAt.getTime()) {
				cluster.lastSeenAt = record.createdAt;
			}

			pushSample(cluster.questions, cluster.questionKeys, record.question);
			pushSample(cluster.reasons, cluster.reasonKeys, gap.reason);
		}
	}

	const terms = collectCoverageTerms(knowledgeBase);
	const pending: KbGapEntry[] = [];
	const covered: CoveredKbGapEntry[] = [];

	for (const cluster of clusters.values()) {
		const coverage = findCoverage(cluster.key, terms);
		const entry: KbGapEntry = {
			topic: cluster.topic,
			key: cluster.key,
			occurrences: cluster.occurrences,
			firstSeenAt: cluster.firstSeenAt,
			lastSeenAt: cluster.lastSeenAt,
			questions: cluster.questions,
			reasons: cluster.reasons,
			variants: [...cluster.variants].sort(),
			coverage,
		};

		if (coverage === null) {
			pending.push(entry);
		} else {
			covered.push({ ...entry, coverage });
		}
	}

	return {
		pending: pending.sort(byPriority),
		covered: covered.sort(byPriority),
		turnsScanned: ordered.length,
		mentions,
	};
}

function formatDate(value: Date): string {
	const month = String(value.getMonth() + 1).padStart(2, '0');
	const day = String(value.getDate()).padStart(2, '0');

	return `${value.getFullYear()}-${month}-${day}`;
}

function formatDateTime(value: Date): string {
	const hours = String(value.getHours()).padStart(2, '0');
	const minutes = String(value.getMinutes()).padStart(2, '0');

	return `${formatDate(value)} ${hours}:${minutes}`;
}

function coverageText(coverage: KbGapCoverage): string {
	const kind = coverage.kind === 'tip' ? '技巧' : '题单';

	return `${kind}「${coverage.label}」中的「${coverage.term}」`;
}

/**
 * 导出成 markdown：可以直接贴进 issue，或照着往 `docs/kb/` 里补文档。
 *
 * 「待补充」按优先级排序，每条都带上原始提问与模型理由——只给一个主题名的话，
 * 补文档的人无从判断该写技巧还是该补题单。
 */
export function renderKbGapMarkdown(report: KbGapReport, generatedAt: Date): string {
	const lines: string[] = [
		'# 知识库扩容清单',
		'',
		`- 生成时间：${formatDateTime(generatedAt)}`,
		`- 统计口径：扫描本机 ${report.turnsScanned} 轮咨询记录中模型标记为「知识库未覆盖」的知识点，共被提到 ${report.mentions} 次`,
		`- 待补充 ${report.pending.length} 条，已被现有知识库覆盖 ${report.covered.length} 条`,
		'',
		'> 补文档时先判断形态：讲概念与套路写 `docs/kb/tips/`，需要练手题目补 `docs/kb/packs/`。',
		'> 知识库补上并重新构建后，对应条目会自动从「待补充」移入「已覆盖」。',
		'',
		'## 待补充',
		'',
	];

	if (report.pending.length === 0) {
		lines.push('（暂无）', '');
	}

	for (const [index, entry] of report.pending.entries()) {
		lines.push(
			`### ${index + 1}. ${entry.topic}`,
			'',
			`- 被提到 ${entry.occurrences} 次，最近 ${formatDate(entry.lastSeenAt)}，最早 ${formatDate(entry.firstSeenAt)}`,
		);

		if (entry.variants.length > 0) {
			lines.push(`- 其它写法：${entry.variants.join('、')}`);
		}

		if (entry.questions.length > 0) {
			lines.push('- 相关提问：');

			for (const question of entry.questions) {
				lines.push(`  - ${question}`);
			}
		}

		if (entry.reasons.length > 0) {
			lines.push('- 模型给出的理由：');

			for (const reason of entry.reasons) {
				lines.push(`  - ${reason}`);
			}
		}

		lines.push('');
	}

	lines.push('## 已覆盖', '');

	if (report.covered.length === 0) {
		lines.push('（暂无）', '');
	}

	for (const entry of report.covered) {
		lines.push(
			`- ${entry.topic}（${entry.occurrences} 次）→ 命中${coverageText(entry.coverage)}`,
		);
	}

	lines.push('');

	return lines.join('\n');
}

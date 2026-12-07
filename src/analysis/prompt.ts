import type { AnalysisResult } from '../domain/analysis';
import { summarizePack, type KbPack, type KbPackSummary, type KnowledgeBase } from '../domain/kb';
import { difficultyQuantile } from '../domain/difficulty';
import type { Platform } from '../domain/platform';
import type { UserProfile } from '../domain/profile';
import type { SubmissionStats } from '../domain/stats';
import type { Submission } from '../domain/submission';
import type { ChatMessage } from './client';

/**
 * Prompt 版本号。
 *
 * 任何会影响模型输出的改动——修改 SYSTEM_PROMPT、
 * 调整 buildUserContent 的字段或结构——都必须手动 +1。
 * 该版本号会进入分析指纹，用来让旧的分析结果失效并触发重新生成。
 *
 * 变更记录：
 * - v2：注入「用户画像」小节；
 * - v3：注入「教练知识库」小节（技巧全量 + 题单映射），并补充知识库使用规则；
 * - v4：题单不再全量注入题目清单，改为「摘要全量 + 按难度带展开 ≤3 个」
 *        （难度中位/四分位/分布 + 知识点构成），并新增用户侧 AC 难度分布。
 */
export const PROMPT_VERSION = 4;

export type BuildAnalysisMessagesInput = {
	submissions: readonly Submission[];
	stats: SubmissionStats;
	/**
	 * 用户画像；`null` 表示本机尚未填写。
	 * 未填写时不注入「用户画像」小节，并在 user content 中显式说明，避免模型臆测。
	 */
	profile: UserProfile | null;
	/**
	 * 教练知识库；不接受 `null`——它是应用自带的常量数据，任何运行环境下都存在。
	 * 知识库内容变化通过 `KB_VERSION` 反映在分析指纹上。
	 */
	kb: KnowledgeBase;
	previousResult?: AnalysisResult | null;
	/**
	 * 注入预算（token）。仅用于收紧题单展开规模，不改变 prompt 模板本身。
	 * 未设置时按常量上限展开，行为与 v4 一致。
	 */
	contextBudget?: number;
};

const SYSTEM_PROMPT = [
	'你是一位算法竞赛教练，负责根据用户的完整提交记录给出下一阶段的训练建议。',
	'',
	'只输出一个 JSON 对象，不要输出 Markdown 代码块、说明文字或任何 JSON 之外的字符。',
	'',
	'输出结构：',
	'{',
	'  "summary": "对当前水平的简要总结",',
	'  "suggestions": [',
	'    {',
	'      "category": "巩固旧知识点 | 接触新知识点 | 提高难度 | 同水平变体 | 重做旧题 | other",',
	'      "title": "一句话建议",',
	'      "detail": "可选的展开说明",',
	'      "relatedProblems": [',
	'        { "platform": "Luogu", "id": "P1001", "name": "题目名", "difficulty": 1 }',
	'      ],',
	'      "basis": "这条建议依据的统计数字或提交记录"',
	'    }',
	'  ],',
	'  "masteryProfile": "可选的知识点掌握情况",',
	'  "followUp": [',
	'    {',
	'      "suggestionRef": "上一轮建议的 title",',
	'      "status": "not-done | in-progress | done",',
	'      "comments": "对完成情况的点评"',
	'    }',
	'  ]',
	'}',
	'',
	'规则：',
	'- category 只能使用上面列出的值；无法归类时使用 "other"。',
	'- suggestions 按优先级从高到低排列，数量根据数据决定，不要为了凑数而编造。',
	'- relatedProblems 可以为空数组；其中的 platform 必须是合法平台，difficulty 可以是 null。',
	'- basis 必须引用输入中的具体事实，例如某类 verdict 的次数、AC 率、某段时间的提交数或具体题目，不要空泛描述。',
	'- 如果输入包含上一轮分析结果，它会在前一条 assistant 消息中；请为上一轮每条 suggestion 输出一条 followUp，suggestionRef 使用对应的 title。',
	'- 如果没有上一轮分析结果，省略 followUp 字段。',
	'- 不要编造输入中不存在的提交记录或题目；信息不足时给出更少但更可靠的建议。',
	'- 如果提供了用户画像：称呼用户时使用 displayName（为空则用 "你"）；建议需结合 goal 与 notes 中声明的目标与约束。',
	'- 画像信息不足时按通用教练口吻给出建议，不要编造画像中不存在的信息。',
	'- 输入中的「教练知识库」是教练团队维护的参考知识：给建议时应优先利用其中的技巧与题单，引用时在 basis 中写明条目 id（形如 [tip-xxx]、[pack-xxx]）。',
	'- 禁止编造知识库中不存在的技巧条目、题单或题号；知识库未覆盖的内容可以按通用教练知识作答，但不要伪装成知识库条目。',
	'- 题单的难度中位/四分位用于判断是否匹配用户当前水平：请与「统计数据」里的 acceptedByDifficulty（按题目去重的 AC 难度分布）对照，不要做跨平台难度换算——洛谷 1–8 的档位与 Codeforces rating 语义不同。',
	'- 只有被展开的题单才附带题目清单；引用未展开的题单时只能写 id、标签与难度分布，禁止编造题号。',
	'- category 的取值与 followUp 的填写规则保持不变，仍按上面的约定执行。',
].join('\n');

/** 画像字段留空时的占位，避免模型把空字符串当成「用户叫这个名字」 */
const PROFILE_EMPTY_FIELD = '（未填写）';

function formatProfileField(value: string): string {
	const trimmed = value.trim();

	return trimmed === '' ? PROFILE_EMPTY_FIELD : trimmed;
}

function formatTags(tags: readonly string[]): string {
	return tags.length === 0 ? '（无）' : tags.join('、');
}

/**
 * 画像小节。`null` 时整节省略，但必须在 user content 中显式声明，
 * 否则模型可能在没有任何画像信息的情况下编造称呼或目标。
 */
function buildProfileSection(profile: UserProfile | null): string[] {
	if (profile === null) {
		return [
			'本次未提供用户画像：请按通用教练口吻给出建议，不要假设用户的身份、目标或时间安排。',
			'',
		];
	}

	return [
		'## 用户画像',
		`- 称呼：${formatProfileField(profile.displayName)}`,
		`- 练习目标：${formatProfileField(profile.goal)}`,
		`- 补充说明：${formatProfileField(profile.notes)}`,
		'',
	];
}

/**
 * 展开策略：全部题单都给摘要，只对「难度带匹配」的少数题单展开题目清单。
 *
 * 全量 696 道题的清单会占用约 2 万 token 的固定成本，而模型真正需要的是
 * 「有哪些题单、难度重心在哪、覆盖什么知识点」；具体题号只需要在候选题单里出现。
 */
const MAX_EXPANDED_PACKS = 3;
/**
 * 展开题目的总预算。真正约束输出规模的是「最多 3 个题单」，这里只是防超大单包
 * （如 148 题的高级数据结构）把它们之外的小包全部挤掉：3 个常规包合计约 320 题。
 */
const MAX_EXPANDED_PROBLEMS = 400;
/**
 * 展开的题目清单最多能占用多少注入预算。剩下的要留给系统提示、统计、提交记录
 * 与上一轮结果——它们是不可裁剪的固定成本。
 */
const EXPANSION_BUDGET_RATIO = 0.35;
/**
 * 单行题目清单的 token 粗估。实测每题约 51 字符（`- 平台/题号 · 知识点`），
 * 按项目既有的「字符数 / 4」口径约 13 token。与 `PromptInspectorPanel` 的粗估保持一致。
 */
const TOKENS_PER_PROBLEM_LINE = 13;
/** 题单难度中位与用户 AC 难度中位的最大差距（同一平台刻度内） */
const MAX_DIFFICULTY_GAP = 1;

/**
 * 由注入预算推导「最多能展开多少道题」。
 *
 * 未设置预算时返回常量上限，行为与改动前完全一致——预算是一个可选的收紧旋钮，
 * 不是新的默认值。
 */
export function resolveExpandedProblemCap(contextBudget?: number): number {
	if (contextBudget === undefined || !Number.isFinite(contextBudget) || contextBudget <= 0) {
		return MAX_EXPANDED_PROBLEMS;
	}

	const cap = Math.floor(
		(contextBudget * EXPANSION_BUDGET_RATIO) / TOKENS_PER_PROBLEM_LINE,
	);

	return Math.max(0, Math.min(MAX_EXPANDED_PROBLEMS, cap));
}

type PackPlan = {
	pack: KbPack;
	summary: KbPackSummary;
	/** 是否在 prompt 中展开题目清单 */
	expanded: boolean;
};

/** 用户在某平台已通过题目的难度中位；无数据时为 `null` */
function acceptedMedian(stats: SubmissionStats, platform: Platform): number | null {
	const entry = stats.acceptedByDifficulty.find((item) => item.platform === platform);

	if (entry === undefined) {
		return null;
	}

	const levels = Object.entries(entry.byDifficulty).map(([level, count]) => ({
		level: Number(level),
		count,
	}));

	if (levels.length === 0) {
		return null;
	}

	return difficultyQuantile(levels, 0.5);
}

/**
 * 选出要展开的题单。规则确定性、可测，不需要二次模型调用：
 * 按「题单难度中位 vs 用户 AC 难度中位」的差距升序，取差距 ≤1 的前 3 个，
 * 并受展开题目的总预算约束（见 `MAX_EXPANDED_PROBLEMS`）。
 *
 * 用户没有数据、或所有题单都超出难度带时，一个都不展开——宁可只给摘要，
 * 也不要为了凑数把明显不匹配的题单塞给模型。
 */
function planPackExpansion(
	kb: KnowledgeBase,
	stats: SubmissionStats,
	maxExpandedProblems: number,
): PackPlan[] {
	const plans: PackPlan[] = kb.packs.map((pack) => ({
		pack,
		summary: summarizePack(pack),
		expanded: false,
	}));

	const ranked: { plan: PackPlan; gap: number; median: number }[] = [];

	for (const plan of plans) {
		const { difficulty } = plan.summary;

		if (difficulty === null) {
			continue;
		}

		const anchor = acceptedMedian(stats, difficulty.platform);

		if (anchor === null) {
			continue;
		}

		ranked.push({
			plan,
			gap: Math.abs(difficulty.median - anchor),
			median: difficulty.median,
		});
	}

	ranked.sort((left, right) => (
		left.gap - right.gap
		// 差距相同时优先更难的一单：宁可略高半档，也不要推荐已经在舒适区的题
		|| right.median - left.median
		|| (left.plan.pack.id < right.plan.pack.id ? -1 : left.plan.pack.id > right.plan.pack.id ? 1 : 0)
	));

	let expandedPacks = 0;
	let expandedProblems = 0;

	for (const { plan, gap } of ranked) {
		if (expandedPacks >= MAX_EXPANDED_PACKS || gap > MAX_DIFFICULTY_GAP) {
			break;
		}

		const size = plan.pack.problems.length;

		if (expandedProblems + size > maxExpandedProblems) {
			continue;
		}

		plan.expanded = true;
		expandedPacks += 1;
		expandedProblems += size;
	}

	return plans;
}

function formatDifficulty(summary: KbPackSummary): string {
	if (summary.difficulty === null) {
		return '（无统一难度数据）';
	}

	const { median, p25, p75, min, max, levels } = summary.difficulty;
	const distribution = levels.map(({ level, count }) => `${level}:${count}`).join(' ');

	return `中位 ${median}，四分位 ${p25}–${p75}，跨度 ${min}–${max}；分布 ${distribution}`;
}

/**
 * 知识库小节：技巧全量展开（title + body + tags），题单给
 * 摘要（题数、难度分布、知识点构成）与「按难度带展开」的题目清单。
 *
 * 题目名与难度**不进** prompt 的题目清单：它们对「推荐哪类题」没有增量信息，却容易被模型
 * 当成用户已有的做题历史。难度只以题单级分布出现，避免逐题难度被当成事实引用。
 */
function buildKnowledgeBaseSection(
	kb: KnowledgeBase,
	stats: SubmissionStats,
	maxExpandedProblems: number,
): string[] {
	const lines: string[] = [
		'## 教练知识库',
		'以下条目由教练团队维护，id 用于引用；给建议时应优先复用其中的做法与题单。',
		'',
		`### 技巧（${kb.tips.length} 条）`,
	];

	if (kb.tips.length === 0) {
		lines.push('（知识库暂未收录技巧条目）');
	}

	for (const tip of kb.tips) {
		lines.push(
			`- [${tip.id}] ${tip.title}`,
			`  标签：${formatTags(tip.tags)}`,
			...tip.body.split(/\r?\n/).map((line) => `  ${line}`),
		);
	}

	lines.push('', `### 题单数据包（${kb.packs.length} 个）`);

	if (kb.packs.length === 0) {
		lines.push('（知识库暂未收录题单）');
		lines.push('');
		return lines;
	}

	const plans = planPackExpansion(kb, stats, maxExpandedProblems);
	const expandedIds = plans.filter((plan) => plan.expanded).map((plan) => plan.pack.id);

	lines.push('难度用平台自身的刻度（洛谷为 1–8 的档位，Codeforces 为 rating 数值），不同平台不可换算。');
	lines.push('难度分布与知识点均由题目表自动统计：中位/四分位是序数分位（取累计题数首次达到该比例的档位），分布写成「难度:题数」。');
	lines.push(expandedIds.length === 0
		? '本次没有题单进入你的难度带，因此未展开任何题目清单：只能引用题单 id、标签与难度分布，不要编造题号。'
		: `已按你的 AC 难度分布展开 ${expandedIds.length} 个题单的题目清单（${expandedIds.join('、')}）；其余题单只有摘要，引用时同样不要编造题号。`);
	lines.push('');

	for (const plan of plans) {
		const { pack, summary } = plan;

		lines.push(`- [${pack.id}] ${pack.name}（${pack.problems.length} 题）`);
		lines.push(`  标签：${formatTags(pack.tags)}`);
		lines.push(`  难度：${formatDifficulty(summary)}`);

		if (summary.topics.length > 0) {
			lines.push(`  知识点：${summary.topics.map((topic) => `${topic.name} ${topic.count}`).join('、')}`);
		}

		if (pack.description.trim() !== '') {
			lines.push(`  说明：${pack.description}`);
		}

		if (!plan.expanded) {
			continue;
		}

		lines.push('  题目（平台/题号 · 知识点）：');

		if (pack.problems.length === 0) {
			lines.push('    （空题单）');
		}

		for (const problem of pack.problems) {
			const topics = problem.topics.length === 0 ? '未标注' : problem.topics.join('、');

			lines.push(`    - ${problem.platform}/${problem.id} · ${topics}`);
		}
	}

	// 末尾留一个空行，让下一个「## 」小节与知识库内容分开
	lines.push('');

	return lines;
}

function buildUserContent(
	submissions: readonly Submission[],
	stats: SubmissionStats,
	profile: UserProfile | null,
	kb: KnowledgeBase,
	hasPreviousResult: boolean,
	maxExpandedProblems: number,
): string {
	const parts = [
		// 画像放在统计数据之前：模型先建立「为谁、为什么练」的上下文，再看数字
		...buildProfileSection(profile),
		...buildKnowledgeBaseSection(kb, stats, maxExpandedProblems),
		'## 统计数据',
		'```json',
		JSON.stringify(stats, null, 2),
		'```',
		'',
		`## 全量提交记录（${submissions.length} 条）`,
		'```json',
		JSON.stringify(submissions),
		'```',
		'',
	];

	parts.push(
		hasPreviousResult
			? '上一条 assistant 消息是上一轮分析结果，请结合它生成新一轮结果并填写 followUp。'
			: '本次没有上一轮分析结果，请省略 followUp 字段。',
		'请只输出符合要求的 JSON。',
	);

	return parts.join('\n');
}

export function buildAnalysisMessages({
	submissions,
	stats,
	profile,
	kb,
	previousResult,
	contextBudget,
}: BuildAnalysisMessagesInput): ChatMessage[] {
	const hasPreviousResult = previousResult !== undefined && previousResult !== null;
	const maxExpandedProblems = resolveExpandedProblemCap(contextBudget);
	const messages: ChatMessage[] = [
		{ role: 'system', content: SYSTEM_PROMPT },
	];

	if (hasPreviousResult) {
		messages.push({
			role: 'assistant',
			content: JSON.stringify(previousResult, null, 2),
		});
	}

	messages.push({
		role: 'user',
		content: buildUserContent(
			submissions,
			stats,
			profile,
			kb,
			hasPreviousResult,
			maxExpandedProblems,
		),
	});

	return messages;
}

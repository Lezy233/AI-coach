import { difficultyQuantile } from '../domain/difficulty';
import {
	summarizePack,
	type KbPack,
	type KbPackSummary,
	type KbTip,
	type KnowledgeBase,
} from '../domain/kb';
import type { Platform } from '../domain/platform';
import { problemKey } from '../domain/problem';
import type { SubmissionStats } from '../domain/stats';

/**
 * 知识库检索：决定「本次把知识库的哪一部分展开给模型」。
 *
 * 两种模式共用同一套注入预算与题单展开上限，区别只在**依据**：
 * - 没有问题时（体检）按「题单难度中位 vs 用户 AC 难度中位」的差距选，规则确定性、可测；
 * - 有问题时（咨询）按问题命中的关键词选，并且**不再受难度带限制**——
 *   用户问「线段树应用」时，命中就是命中，难度是否越界由模型结合题单难度分布自行判断。
 *
 * 之所以放在组装层而不是领域层：它同时依赖知识库与用户统计，是「怎么组 prompt」的一部分，
 * 领域层只提供条目与摘要。
 */

/**
 * 展开策略：全部题单都给摘要，只对少数题单展开题目清单。
 *
 * 全量 696 道题的清单会占用约 2 万 token 的固定成本，而模型真正需要的是
 * 「有哪些题单、难度重心在哪、覆盖什么知识点」；具体题号只需要在候选题单里出现。
 */
export const MAX_EXPANDED_PACKS = 3;
/**
 * 展开题目的总预算。真正约束输出规模的是「最多 3 个题单」，这里只是防超大单包
 * （如 148 题的高级数据结构）把它们之外的小包全部挤掉：3 个常规包合计约 320 题。
 */
export const MAX_EXPANDED_PROBLEMS = 400;
/**
 * 单行题目清单的 token 粗估。实测每题约 51 字符（`- 平台/题号 · 知识点`），
 * 按项目既有的「字符数 / 4」口径约 13 token。与 `budget.ts` 的粗估保持一致。
 */
const TOKENS_PER_PROBLEM_LINE = 13;
/** 题单难度中位与用户 AC 难度中位的最大差距（同一平台刻度内） */
const MAX_DIFFICULTY_GAP = 1;

export type KbPackPlan = {
	pack: KbPack;
	summary: KbPackSummary;
	/** 是否在 prompt 中展开题目清单 */
	expanded: boolean;
	/** 问题命中得分；没有问题或未命中时为 0 */
	score: number;
};

export type KbRetrieval = {
	plans: KbPackPlan[];
	/** 本次注入的技巧条目：没有问题时为全量，有问题时只留命中的 */
	tips: KbTip[];
	/** 被展开题目清单的题单 id，顺序与 `plans` 一致 */
	expandedIds: string[];
	/**
	 * 本次注入里出现过的题目键（`Platform/id`）。
	 * 咨询模式用它做白名单校验：模型推荐的题目必须落在这个集合内，否则视为编造。
	 */
	candidateKeys: ReadonlySet<string>;
	/** 实际参与匹配的关键词；没有问题时为空数组 */
	queryTerms: string[];
};

export type RetrieveKbInput = {
	kb: KnowledgeBase;
	stats: SubmissionStats;
	/** 用户问题；`null` / 空白串表示没有问题（体检模式） */
	query?: string | null;
	/**
	 * 可用于展开题目清单的 token 预算。
	 *
	 * 注意这是**已经切好的一块**，不是总注入预算：比例由调用方（`prompt.ts` /
	 * `consult-prompt.ts`）按 `budget.ts` 的分配顺序决定，这里只负责把它换算成题数上限。
	 */
	expansionBudget?: number;
};

/**
 * 由展开预算推导「最多能展开多少道题」。
 *
 * 未设置预算时返回常量上限——预算是可选的收紧旋钮，不是新的默认值。
 * 预算为 `0` 是**合法值**（固定成本已经吃光了预算），此时一题都不展开；
 * 只有未设置、非有限值或负数才视为「没有预算约束」。
 */
export function resolveExpandedProblemCap(expansionBudget?: number): number {
	if (expansionBudget === undefined || !Number.isFinite(expansionBudget) || expansionBudget < 0) {
		return MAX_EXPANDED_PROBLEMS;
	}

	return Math.max(
		0,
		Math.min(MAX_EXPANDED_PROBLEMS, Math.floor(expansionBudget / TOKENS_PER_PROBLEM_LINE)),
	);
}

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

function compareId(left: string, right: string): number {
	if (left === right) {
		return 0;
	}

	return left < right ? -1 : 1;
}

/**
 * 把问题切成匹配用的关键词。
 *
 * 中文没有空格分隔，「线段树应用」整体去子串匹配会漏掉只写了「线段树」的题单，
 * 因此对汉字连续段取 2–4 字滑窗；英文与数字按整词切。
 * 词长本身作为权重：越长的片段命中越说明对上了。
 */
export function queryTermsOf(query: string): string[] {
	const runs = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((run) => run !== '');
	const terms = new Set<string>();

	for (const run of runs) {
		if (run.length === 1) {
			terms.add(run);
			continue;
		}

		if (!/\p{Script=Han}/u.test(run)) {
			terms.add(run);
			continue;
		}

		for (let length = 2; length <= Math.min(4, run.length); length += 1) {
			for (let start = 0; start + length <= run.length; start += 1) {
				terms.add(run.slice(start, start + length));
			}
		}
	}

	return [...terms].sort(compareId);
}

function scoreText(text: string, terms: readonly string[]): number {
	if (terms.length === 0) {
		return 0;
	}

	const haystack = text.toLowerCase();
	let score = 0;

	for (const term of terms) {
		if (haystack.includes(term)) {
			score += term.length;
		}
	}

	return score;
}

/** 题单的可检索文本：标题、说明、标签，以及逐题的题号、题目名与知识点 */
function packSearchText(pack: KbPack): string {
	const parts = [pack.name, pack.description, ...pack.tags];

	for (const problem of pack.problems) {
		parts.push(problem.id, problem.name, ...problem.topics);
	}

	return parts.join('\n');
}

function tipSearchText(tip: KbTip): string {
	return [tip.title, tip.body, ...tip.tags].join('\n');
}

/**
 * 没有问题时的展开计划：按「题单难度中位 vs 用户 AC 难度中位」的差距升序，
 * 取差距 ≤1 的前 3 个，并受展开题目的总预算约束。
 *
 * 用户没有数据、或所有题单都超出难度带时，一个都不展开——宁可只给摘要，
 * 也不要为了凑数把明显不匹配的题单塞给模型。
 */
function planByDifficultyBand(
	plans: KbPackPlan[],
	stats: SubmissionStats,
	maxExpandedProblems: number,
): void {
	const ranked: { plan: KbPackPlan; gap: number; median: number }[] = [];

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
		|| compareId(left.plan.pack.id, right.plan.pack.id)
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
}

/**
 * 有问题时的展开计划：命中得分的题单优先展开，不受难度带限制。
 *
 * 得分相同时仍按难度差距升序——同样是命中，贴近当前水平的更适合先做。
 * 命中数为 0 的题单一律不展开：用户问的是具体知识点，塞一个无关题单只会稀释上下文。
 */
function planByQuery(
	plans: KbPackPlan[],
	stats: SubmissionStats,
	maxExpandedProblems: number,
): void {
	const gapOf = (plan: KbPackPlan): number => {
		const { difficulty } = plan.summary;

		if (difficulty === null) {
			return Number.POSITIVE_INFINITY;
		}

		const anchor = acceptedMedian(stats, difficulty.platform);

		return anchor === null ? Number.POSITIVE_INFINITY : Math.abs(difficulty.median - anchor);
	};

	const ranked = plans
		.filter((plan) => plan.score > 0)
		.sort((left, right) => (
			right.score - left.score
			|| gapOf(left) - gapOf(right)
			|| compareId(left.pack.id, right.pack.id)
		));

	let expandedPacks = 0;
	let expandedProblems = 0;

	for (const plan of ranked) {
		if (expandedPacks >= MAX_EXPANDED_PACKS) {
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
}

export function retrieveKb({
	kb,
	stats,
	query,
	expansionBudget,
}: RetrieveKbInput): KbRetrieval {
	const trimmed = query?.trim() ?? '';
	const queryTerms = trimmed === '' ? [] : queryTermsOf(trimmed);
	const maxExpandedProblems = resolveExpandedProblemCap(expansionBudget);

	const plans: KbPackPlan[] = kb.packs.map((pack) => ({
		pack,
		summary: summarizePack(pack),
		expanded: false,
		score: queryTerms.length === 0 ? 0 : scoreText(packSearchText(pack), queryTerms),
	}));

	if (queryTerms.length === 0) {
		planByDifficultyBand(plans, stats, maxExpandedProblems);
	} else {
		planByQuery(plans, stats, maxExpandedProblems);
	}

	const tips = queryTerms.length === 0
		? kb.tips
		: kb.tips.filter((tip) => scoreText(tipSearchText(tip), queryTerms) > 0);

	const expandedIds = plans.filter((plan) => plan.expanded).map((plan) => plan.pack.id);
	const candidateKeys = new Set<string>();

	for (const plan of plans) {
		if (!plan.expanded) {
			continue;
		}

		for (const problem of plan.pack.problems) {
			candidateKeys.add(problemKey(problem));
		}
	}

	return { plans, tips, expandedIds, candidateKeys, queryTerms };
}

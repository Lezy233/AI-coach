import type { Platform } from './platform';
import { problemKey } from './problem';
import type { Submission } from './submission';

/**
 * 代码习惯统计。
 *
 * 只聚合**提交列表接口本来就有**的执行特征，不涉及源码，因此零额外抓取、
 * 也不外发任何用户代码。这是「代码风格分析」的元数据层：
 * 它能回答「用什么语言、代码多长」，答不了「有没有压行、命名是否随意」——
 * 后者必须看源码，属于另一件事。
 *
 * 刻意**不聚合耗时与内存**：这两个量跨题不可比（同一份代码在 O(n) 与 O(n²) 题上
 * 差三个数量级），中位数放进 prompt 只会诱导模型编出「你常数偏大」这类
 * 无法据以行动的结论。字段仍然落库，供将来做同题对比时使用。
 */

/** AC 题目的源码字节数分位 */
export type CodeLengthSummary = {
	/** 参与统计的题目数（按题目去重） */
	sample: number;
	/** 中位数 */
	median: number;
	/** 下四分位 */
	p25: number;
	/** 上四分位 */
	p75: number;
};

export type CodeHabitPlatformStats = {
	platform: Platform;
	/** 该平台的提交总数 */
	submissions: number;
	/** 其中带语言字段的条数 */
	withLanguage: number;
	/** 语言 → 提交数，按次数降序、同次数按名称升序 */
	byLanguage: Record<string, number>;
	/** AC 题目的源码字节数分位；没有可用样本时为 `null` */
	codeLength: CodeLengthSummary | null;
};

export type CodeHabitStats = {
	/** 按平台名升序；只含至少有一项执行特征的提交的平台 */
	byPlatform: CodeHabitPlatformStats[];
	/**
	 * 有提交记录、但**完全没有任何执行特征**的平台。
	 *
	 * 两种成因必须让教练区分得开：平台本身不提供（如未回填的旧记录），
	 * 与用户确实没交过题。单独列出而不是省略，
	 * 是为了避免模型把「没有数据」读成「用户只用一种语言」。
	 */
	platformsWithoutMetrics: Platform[];
};

/**
 * 最近秩分位：返回排序后**真实出现过**的值，不做线性插值。
 *
 * 与 `difficulty.ts` 的序数分位口径一致——不插值就不会出现「没有任何一次提交
 * 是这个长度」的数字。区别在于难度必须落在档位上（5.5 档不存在），
 * 而长度是连续量，因此直接取观测值即可。
 */
function nearestRank(sorted: readonly number[], p: number): number {
	const target = Math.ceil(sorted.length * p);

	return sorted[Math.min(sorted.length - 1, Math.max(0, target - 1))];
}

function summarizeCodeLength(values: readonly number[]): CodeLengthSummary | null {
	if (values.length === 0) {
		return null;
	}

	const sorted = [...values].sort((left, right) => left - right);

	return {
		sample: sorted.length,
		median: nearestRank(sorted, 0.5),
		p25: nearestRank(sorted, 0.25),
		p75: nearestRank(sorted, 0.75),
	};
}

type Accumulator = {
	submissions: number;
	withLanguage: number;
	languages: Map<string, number>;
	/** 题目 → 该题最后一次 AC 提交的源码字节数 */
	codeLengthByProblem: Map<string, { time: number; submitId: number; length: number }>;
};

function emptyAccumulator(): Accumulator {
	return {
		submissions: 0,
		withLanguage: 0,
		languages: new Map<string, number>(),
		codeLengthByProblem: new Map(),
	};
}

/**
 * 逐条提交累加。
 *
 * 语言按**提交**计数（同一道题换语言重交是真实信号，按题去重会抹掉它）；
 * 代码长度按**题目**去重，每题只取最后一次 AC——前面的提交往往是调试版本，
 * 最后一次 AC 才接近「交出去的代码」，把它们混在一起会把分位数拉向半成品。
 */
function accumulate(submissions: readonly Submission[]): {
	byPlatform: CodeHabitPlatformStats[];
	platformsWithoutMetrics: Platform[];
} {
	const accumulators = new Map<Platform, Accumulator>();
	const seen = new Set<Platform>();

	for (const submission of submissions) {
		seen.add(submission.platform);

		const accumulator = accumulators.get(submission.platform) ?? emptyAccumulator();

		accumulators.set(submission.platform, accumulator);
		accumulator.submissions += 1;

		const { language, codeLength } = submission.metrics;

		if (language !== null) {
			accumulator.withLanguage += 1;
			accumulator.languages.set(language, (accumulator.languages.get(language) ?? 0) + 1);
		}

		if (submission.submitStatus !== 'AC' || codeLength === null) {
			continue;
		}

		const key = problemKey(submission.problem);
		const time = submission.submitTime.getTime();
		const known = accumulator.codeLengthByProblem.get(key);

		// 同题多条 AC 时取最后一次；时间相同按提交编号兜底，保证结果可复现
		if (
			known === undefined
			|| time > known.time
			|| (time === known.time && submission.submitId > known.submitId)
		) {
			accumulator.codeLengthByProblem.set(key, {
				time,
				submitId: submission.submitId,
				length: codeLength,
			});
		}
	}

	const byPlatform: CodeHabitPlatformStats[] = [...accumulators.entries()]
		.map(([platform, accumulator]) => ({
			platform,
			submissions: accumulator.submissions,
			withLanguage: accumulator.withLanguage,
			byLanguage: Object.fromEntries(
				[...accumulator.languages.entries()].sort((left, right) => (
					right[1] - left[1] || (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0)
				)),
			),
			codeLength: summarizeCodeLength(
				[...accumulator.codeLengthByProblem.values()].map((entry) => entry.length),
			),
		}))
		.filter((entry) => entry.withLanguage > 0 || entry.codeLength !== null)
		.sort((left, right) => (
			left.platform < right.platform ? -1 : left.platform > right.platform ? 1 : 0
		));

	const covered = new Set(byPlatform.map((entry) => entry.platform));

	return {
		byPlatform,
		platformsWithoutMetrics: [...seen]
			.filter((platform) => !covered.has(platform))
			.sort((left, right) => (left < right ? -1 : left > right ? 1 : 0)),
	};
}

export function computeCodeHabitStats(submissions: readonly Submission[]): CodeHabitStats {
	return accumulate(submissions);
}

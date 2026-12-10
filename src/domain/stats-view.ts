import type { Platform } from './platform';
import type { DifficultyDistribution, TagDistribution } from './stats';

/**
 * 统计视图的纯计算：把 `computeStats` 的结果整理成图表直接可用的形状。
 *
 * 放在 domain 层而不是组件里，是为了让「分桶口径」可单测——
 * 难度分桶一旦错了，图看起来仍然很像样，只是数字没有意义。
 */

export type DifficultyBucket = {
	/** 桶起点（step 为 1 时就是难度值本身） */
	from: number;
	/** x 轴标签 */
	label: string;
	count: number;
};

/**
 * 难度分桶步长。
 *
 * 三种口径不能混用：Codeforces 的 rating 天然 100 一档；AtCoder 的难度是 IRT
 * 连续估计值（可为负），按 400 一档才看得出梯度；洛谷等档位制平台每个取值自成一档。
 */
export function difficultyStep(platform: Platform): number {
	switch (platform) {
		case 'Codeforces':
		case 'CFGym':
			return 100;
		case 'AtCoder':
			return 400;
		default:
			return 1;
	}
}

/** 单张柱状图最多画多少个桶，防止异常数据把图撑成一条线 */
const MAX_BUCKETS = 40;

/**
 * 把难度分布按平台口径分桶。
 *
 * step > 1 时会把中间没有题的档位补成 0：x 轴连续才看得出「哪一档空着」，
 * 只画有题的档会让分布看起来比实际更集中。
 */
export function bucketDifficulties(distribution: DifficultyDistribution): DifficultyBucket[] {
	const step = difficultyStep(distribution.platform);
	const counts = new Map<number, number>();

	for (const [key, count] of Object.entries(distribution.byDifficulty)) {
		const value = Number(key);

		if (!Number.isFinite(value)) {
			continue;
		}

		const from = step === 1 ? value : Math.floor(value / step) * step;

		counts.set(from, (counts.get(from) ?? 0) + count);
	}

	if (counts.size === 0) {
		return [];
	}

	const froms = [...counts.keys()].sort((left, right) => left - right);

	if (step === 1) {
		return froms.map((from) => ({ from, label: String(from), count: counts.get(from) ?? 0 }));
	}

	const first = froms[0];
	const last = froms[froms.length - 1];
	const buckets: DifficultyBucket[] = [];

	for (let from = first; from <= last && buckets.length < MAX_BUCKETS; from += step) {
		buckets.push({ from, label: String(from), count: counts.get(from) ?? 0 });
	}

	return buckets;
}

export type TagSlice = {
	tag: string;
	count: number;
	/** 汇总项（「其他」），不是真实标签 */
	isOther: boolean;
};

/** 环形图最多单独列出的标签数，其余合并成「其他」 */
export const TAG_SLICE_LIMIT = 8;

/**
 * 取前 N 个标签，其余合并成「其他」。
 *
 * 注意口径：一道题可以有多个标签，因此各项之和大于 AC 题数，
 * 环形图表示的是「标签出现次数」的构成，不是题目占比。
 */
export function topTagSlices(distribution: TagDistribution, limit = TAG_SLICE_LIMIT): TagSlice[] {
	const entries = Object.entries(distribution.byTag).sort(
		(left, right) => right[1] - left[1] || (left[0] < right[0] ? -1 : 1),
	);

	if (entries.length <= limit) {
		return entries.map(([tag, count]) => ({ tag, count, isOther: false }));
	}

	const head = entries.slice(0, limit).map(([tag, count]) => ({ tag, count, isOther: false }));
	const rest = entries.slice(limit).reduce((sum, [, count]) => sum + count, 0);

	return [...head, { tag: '其他', count: rest, isOther: true }];
}

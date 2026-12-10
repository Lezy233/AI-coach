/**
 * 难度分的序数统计。
 *
 * 难度不是连续量：洛谷是 1–8 的档位，Codeforces 是 rating 数值，两者语义不同。
 * 因此分位数用「累计题目数首次达到该比例所落在的档位」定义，不做线性插值——
 * 插值会算出 5.5 这种不存在的难度，也会让不同平台的数字看起来可以互相比较。
 *
 * 本模块是纯函数，零 I/O；题单摘要（kb.ts）与用户统计（stats.ts）共用同一套口径，
 * 否则「题单中位 6」与「用户 AC 中位 6」就是两个不可比的数字。
 */

export type DifficultyLevelCount = {
	level: number;
	count: number;
};

/** 把逐题难度压成升序的档位计数 */
export function countDifficultyLevels(values: readonly number[]): DifficultyLevelCount[] {
	const counts = new Map<number, number>();

	for (const value of values) {
		counts.set(value, (counts.get(value) ?? 0) + 1);
	}

	return [...counts.entries()]
		.sort((left, right) => left[0] - right[0])
		.map(([level, count]) => ({ level, count }));
}

/**
 * 序数分位：`p = 0.25 / 0.5 / 0.75` 分别是四分位与中位。
 * 返回值一定是某个真实存在的难度档位，不会出现插值结果。
 */
export function difficultyQuantile(levels: readonly DifficultyLevelCount[], p: number): number {
	const total = levels.reduce((sum, item) => sum + item.count, 0);

	if (total === 0) {
		throw new Error('难度分位需要至少一道题');
	}

	if (!(p > 0 && p <= 1)) {
		throw new Error(`分位参数必须在 (0, 1] 区间内，当前为 ${p}`);
	}

	const target = Math.ceil(total * p);
	let cumulative = 0;

	for (const item of levels) {
		cumulative += item.count;

		if (cumulative >= target) {
			return item.level;
		}
	}

	return levels[levels.length - 1].level;
}

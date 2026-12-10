import { describe, expect, it } from 'vitest';
import { bucketDifficulties, difficultyStep, topTagSlices } from './stats-view';

describe('difficultyStep', () => {
	it('按平台口径给步长', () => {
		expect(difficultyStep('Codeforces')).toBe(100);
		expect(difficultyStep('CFGym')).toBe(100);
		expect(difficultyStep('AtCoder')).toBe(400);
		expect(difficultyStep('Luogu')).toBe(1);
		expect(difficultyStep('QOJ')).toBe(1);
	});
});

describe('bucketDifficulties', () => {
	it('Codeforces 按 100 分桶，并把中间空档补成 0', () => {
		expect(
			bucketDifficulties({
				platform: 'Codeforces',
				byDifficulty: { '800': 3, '1200': 1, '1250': 2 },
			}),
		).toStrictEqual([
			{ from: 800, label: '800', count: 3 },
			{ from: 900, label: '900', count: 0 },
			{ from: 1000, label: '1000', count: 0 },
			{ from: 1100, label: '1100', count: 0 },
			{ from: 1200, label: '1200', count: 3 },
		]);
	});

	it('AtCoder 的 IRT 估计值可为负，按 400 向下取整', () => {
		expect(
			bucketDifficulties({
				platform: 'AtCoder',
				byDifficulty: { '-350': 2, '100': 1, '799': 4 },
			}),
		).toStrictEqual([
			{ from: -400, label: '-400', count: 2 },
			{ from: 0, label: '0', count: 1 },
			{ from: 400, label: '400', count: 4 },
		]);
	});

	it('档位制平台每个取值自成一档，不补空档', () => {
		expect(
			bucketDifficulties({
				platform: 'Luogu',
				byDifficulty: { '2': 5, '4': 1 },
			}),
		).toStrictEqual([
			{ from: 2, label: '2', count: 5 },
			{ from: 4, label: '4', count: 1 },
		]);
	});

	it('空分布返回空数组', () => {
		expect(bucketDifficulties({ platform: 'Codeforces', byDifficulty: {} })).toStrictEqual([]);
	});
});

describe('topTagSlices', () => {
	it('不超过上限时原样返回', () => {
		expect(
			topTagSlices({ platform: 'Codeforces', byTag: { greedy: 3, math: 1 } }),
		).toStrictEqual([
			{ tag: 'greedy', count: 3, isOther: false },
			{ tag: 'math', count: 1, isOther: false },
		]);
	});

	it('超出上限时把长尾合并成「其他」', () => {
		const byTag = Object.fromEntries(
			Array.from({ length: 11 }, (_, index) => [`tag${index}`, 20 - index]),
		);

		const slices = topTagSlices({ platform: 'Codeforces', byTag });

		expect(slices).toHaveLength(9);
		expect(slices.slice(0, 8).every((slice) => slice.isOther === false)).toBe(true);
		expect(slices[8]).toStrictEqual({ tag: '其他', count: 12 + 11 + 10, isOther: true });
	});
});

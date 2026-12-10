import { describe, expect, it } from 'vitest';
import { summarizePack, type KbPack, type KbPackProblem } from './kb';

function problem(overrides: Partial<KbPackProblem> = {}): KbPackProblem {
	return {
		platform: 'Luogu',
		id: 'P1001',
		name: 'A+B Problem',
		difficulty: 1,
		tags: [],
		topics: ['模拟'],
		...overrides,
	};
}

function pack(problems: KbPackProblem[]): KbPack {
	return {
		id: 'pack-test',
		name: '测试题单',
		description: '',
		tags: ['测试'],
		problems,
	};
}

describe('summarizePack', () => {
	it('分位取序数分位，不做线性插值', () => {
		// 1,2,2,3：插值会给出 2.75 这种不存在的难度，序数分位必须落在真实档位上
		const summary = summarizePack(pack([
			problem({ id: 'P1', difficulty: 1 }),
			problem({ id: 'P2', difficulty: 2 }),
			problem({ id: 'P3', difficulty: 2 }),
			problem({ id: 'P4', difficulty: 3 }),
		]));

		expect(summary.difficulty).toStrictEqual({
			platform: 'Luogu',
			levels: [
				{ level: 1, count: 1 },
				{ level: 2, count: 2 },
				{ level: 3, count: 1 },
			],
			total: 4,
			min: 1,
			max: 3,
			p25: 1,
			median: 2,
			p75: 2,
		});
	});

	it('难度为 null 的题不参与统计，也不计入 total', () => {
		const summary = summarizePack(pack([
			problem({ id: 'P1', difficulty: 4 }),
			problem({ id: 'P2', difficulty: null }),
		]));

		expect(summary.difficulty?.total).toBe(1);
		expect(summary.difficulty?.levels).toStrictEqual([{ level: 4, count: 1 }]);
	});

	it('平台混杂或全无难度时不给难度摘要', () => {
		expect(summarizePack(pack([
			problem({ id: 'P1', difficulty: 3 }),
			problem({ id: 'CF1A', platform: 'Codeforces', difficulty: 1500 }),
		])).difficulty).toBeNull();

		expect(summarizePack(pack([problem({ difficulty: null })])).difficulty).toBeNull();
	});

	it('知识点按题数降序、同数按名称升序，并截断到上限', () => {
		const summary = summarizePack(pack([
			problem({ id: 'P1', topics: ['搜索', '模拟', '剪枝'] }),
			problem({ id: 'P2', topics: ['搜索', '模拟'] }),
			problem({ id: 'P3', topics: ['搜索', 'BFS'] }),
		]), 2);

		expect(summary.topics).toStrictEqual([
			{ name: '搜索', count: 3 },
			{ name: '模拟', count: 2 },
		]);
	});
});

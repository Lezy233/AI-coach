import { describe, expect, it } from 'vitest';
import type { KbPack, KbTip, KnowledgeBase } from '../domain/kb';
import { computeStats } from '../domain/stats';
import { EMPTY_SUBMISSION_METRICS, type Submission } from '../domain/submission';
import { queryTermsOf, retrieveKb } from './kb-retrieve';

function makePack(
	id: string,
	name: string,
	tags: string[],
	problems: KbPack['problems'],
	description = '',
): KbPack {
	return { id, name, description, tags, problems };
}

function problem(
	id: string,
	difficulty: number | null,
	topics: string[],
	name = `题目 ${id}`,
): KbPack['problems'][number] {
	return { platform: 'Luogu', id, name, difficulty, tags: [], topics };
}

function tip(id: string, title: string, body: string, tags: string[]): KbTip {
	return { id, title, body, tags };
}

const kb: KnowledgeBase = {
	tips: [
		tip('tip-segment-tree', '线段树常见应用', '区间修改、懒标记与可持久化。', ['数据结构', '线段树']),
		tip('tip-contest-reading', '比赛读题与时间分配', 'XCPC 赛制下先通读题目再决定顺序。', ['比赛', '赛制']),
	],
	packs: [
		makePack('pack-segment-tree', '高级数据结构', ['线段树', '树状数组'], [
			problem('P3372', 5, ['线段树', '懒标记']),
			problem('P3373', 6, ['线段树', '区间修改']),
		]),
		makePack('pack-graph', '图论', ['最短路', '网络流'], [
			problem('P4779', 4, ['最短路']),
			problem('P3376', 7, ['网络流']),
		]),
		makePack('pack-dp', '动态规划', ['背包', '区间 DP'], [
			problem('P1048', 3, ['背包']),
		]),
	],
};

/** 用户只 AC 过难度 4 的题，因此难度带锚在 4 */
const submissions: Submission[] = [
	{
		platform: 'Luogu',
		submitId: 1,
		submitTime: new Date('2025-11-12T12:00:00.000Z'),
		submitStatus: 'AC',
		submitScore: 100,
		submitContest: null,
		metrics: EMPTY_SUBMISSION_METRICS,
		problem: { platform: 'Luogu', id: 'P4779', name: '单源最短路径', difficulty: 4, tags: [] },
	},
];

const stats = computeStats(submissions);

describe('queryTermsOf', () => {
	it('中文按 2–4 字滑窗切分，英文数字按整词', () => {
		expect(queryTermsOf('线段树应用')).toStrictEqual(
			['应用', '树应', '树应用', '段树', '段树应', '段树应用', '线段', '线段树', '线段树应'],
		);
		expect(queryTermsOf('segment tree 线段树')).toStrictEqual(
			['segment', 'tree', '段树', '线段', '线段树'],
		);
	});

	it('单字成词，标点与空白被丢弃', () => {
		expect(queryTermsOf('树')).toStrictEqual(['树']);
		expect(queryTermsOf('  树，  DP！ ')).toStrictEqual(['dp', '树']);
	});

	it('空问题不产生关键词', () => {
		expect(queryTermsOf('')).toStrictEqual([]);
		expect(queryTermsOf('   ')).toStrictEqual([]);
	});
});

describe('retrieveKb（没有问题：难度带）', () => {
	it('技巧全量、关键词为空', () => {
		const result = retrieveKb({ kb, stats });

		expect(result.queryTerms).toStrictEqual([]);
		expect(result.tips).toHaveLength(kb.tips.length);
	});

	it('只展开难度中位落在锚点 ±1 内的题单', () => {
		const result = retrieveKb({ kb, stats });

		// pack-graph 中位 5.5（4 与 7 的序数分位取 4），pack-dp 中位 3，
		// 两者与锚点 4 的差距都为 1；pack-segment-tree 中位 5，差距 1
		expect(result.expandedIds.length).toBeGreaterThan(0);
		expect(result.expandedIds.length).toBeLessThanOrEqual(3);
	});

	it('没有用户数据时一个都不展开', () => {
		const result = retrieveKb({ kb, stats: computeStats([]) });

		expect(result.expandedIds).toStrictEqual([]);
		expect(result.candidateKeys.size).toBe(0);
	});
});

describe('retrieveKb（有问题：命中优先）', () => {
	it('命中的题单被展开，即使难度超出用户难度带', () => {
		// 难度带锚点是 4，线段书包中位 5；这里靠命中而不是难度带选中它
		const tight = retrieveKb({ kb, stats, expansionBudget: 400_000 });
		const hit = retrieveKb({ kb, stats, query: '线段树应用' });

		expect(hit.expandedIds).toContain('pack-segment-tree');
		expect(hit.queryTerms.length).toBeGreaterThan(0);
		expect(tight.queryTerms).toStrictEqual([]);
	});

	it('未命中的题单不展开，命中数为零时一个都不展开', () => {
		const hit = retrieveKb({ kb, stats, query: '线段树应用' });

		expect(hit.expandedIds).not.toContain('pack-dp');

		const miss = retrieveKb({ kb, stats, query: '计算几何' });

		expect(miss.expandedIds).toStrictEqual([]);
		expect(miss.candidateKeys.size).toBe(0);
	});

	it('技巧只保留命中的条目', () => {
		const hit = retrieveKb({ kb, stats, query: '线段树应用' });

		expect(hit.tips.map((item) => item.id)).toStrictEqual(['tip-segment-tree']);

		const contest = retrieveKb({ kb, stats, query: '下周打 XCPC 新生赛' });

		expect(contest.tips.map((item) => item.id)).toContain('tip-contest-reading');

		const miss = retrieveKb({ kb, stats, query: '计算几何' });

		expect(miss.tips).toStrictEqual([]);
	});

	it('candidateKeys 只包含被展开题单的题目，格式为 Platform/id', () => {
		const hit = retrieveKb({ kb, stats, query: '线段树应用' });

		expect([...hit.candidateKeys].sort()).toStrictEqual([
			'Luogu/P3372',
			'Luogu/P3373',
		]);
	});

	it('命中得分更高的题单排在前面', () => {
		const result = retrieveKb({ kb, stats, query: '线段树与最短路' });

		expect(result.expandedIds[0]).toBe('pack-segment-tree');
	});

	it('题号也能命中：用户直接问某道题', () => {
		const result = retrieveKb({ kb, stats, query: 'P3376' });

		expect(result.expandedIds).toStrictEqual(['pack-graph']);
	});

	it('注入预算同样约束问题模式下的展开规模', () => {
		const result = retrieveKb({ kb, stats, query: '线段树应用', expansionBudget: 1 });

		expect(result.expandedIds).toStrictEqual([]);
		expect(result.candidateKeys.size).toBe(0);
	});
});

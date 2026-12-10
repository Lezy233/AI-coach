import { describe, expect, it } from 'vitest';
import type { KnowledgeBase } from './kb';
import {
	collectKbGaps,
	normalizeGapTopic,
	renderKbGapMarkdown,
	type ConsultGapRecord,
} from './kb-gaps';

const knowledgeBase: KnowledgeBase = {
	tips: [
		{
			id: 'tip-fast-io',
			title: 'C++ 关同步放宽输入',
			body: '正文',
			tags: ['常数优化', '输入输出'],
		},
	],
	packs: [
		{
			id: 'pack-segtree',
			name: '线段树专题',
			description: '',
			tags: ['数据结构'],
			problems: [
				{
					platform: 'Luogu',
					id: 'P3372',
					name: '区间求和',
					difficulty: 3,
					tags: [],
					topics: ['线段树', 'dprate 优化'],
				},
			],
		},
	],
};

function record(
	question: string,
	gaps: { topic: string; reason?: string }[],
	createdAt = new Date(2026, 11, 1, 10, 0, 0),
): ConsultGapRecord {
	return {
		createdAt,
		question,
		gaps: gaps.map((gap) => ({ topic: gap.topic, reason: gap.reason ?? '' })),
	};
}

describe('normalizeGapTopic', () => {
	it('归一大小写、全角、空白与标点', () => {
		expect(normalizeGapTopic('线段树 懒标记')).toBe('线段树懒标记');
		expect(normalizeGapTopic('线段树（懒标记）')).toBe('线段树懒标记');
		expect(normalizeGapTopic('Ｓegment Tree')).toBe('segmenttree');
		expect(normalizeGapTopic('  树状数组，')).toBe('树状数组');
	});

	it('保留符号：C++ 不能被归一成 C', () => {
		expect(normalizeGapTopic('C++')).toBe('c++');
		expect(normalizeGapTopic('C')).toBe('c');
		expect(normalizeGapTopic('C++')).not.toBe(normalizeGapTopic('C'));
	});
});

describe('collectKbGaps', () => {
	it('同一缺口的不同写法归成一条，主题取最早出现的写法', () => {
		const report = collectKbGaps([
			record('问题一', [{ topic: '树状数组求区间第 k 小' }], new Date(2026, 11, 3)),
			record('问题二', [{ topic: '树状数组求区间第k小' }], new Date(2026, 11, 1)),
			record('问题三', [{ topic: '树状数组 求区间第 k 小！' }], new Date(2026, 11, 2)),
		], knowledgeBase);

		expect(report.pending).toHaveLength(1);
		expect(report.pending[0].topic).toBe('树状数组求区间第k小');
		expect(report.pending[0].occurrences).toBe(3);
		expect(report.pending[0].variants).toStrictEqual([
			'树状数组 求区间第 k 小！',
			'树状数组求区间第 k 小',
		]);
		expect(report.mentions).toBe(3);
		expect(report.turnsScanned).toBe(3);
	});

	it('与记录传入顺序无关：最早 / 最近时间按内容判定', () => {
		const first = record('早期', [{ topic: '后缀自动机' }], new Date(2026, 11, 1));
		const last = record('近期', [{ topic: '后缀自动机' }], new Date(2026, 11, 9));
		const forward = collectKbGaps([first, last], knowledgeBase);
		const backward = collectKbGaps([last, first], knowledgeBase);

		expect(backward.pending).toStrictEqual(forward.pending);
		expect(forward.pending[0].firstSeenAt).toStrictEqual(new Date(2026, 11, 1));
		expect(forward.pending[0].lastSeenAt).toStrictEqual(new Date(2026, 11, 9));
		expect(forward.pending[0].questions).toStrictEqual(['早期', '近期']);
	});

	it('提问与理由样本去重且最多保留 3 条', () => {
		const report = collectKbGaps([
			record('怎么学', [{ topic: '后缀数组', reason: '需要讲解' }]),
			record('怎么学', [{ topic: '后缀数组', reason: '需要讲解' }]),
			record('求题目', [{ topic: '后缀数组', reason: '需要题目' }]),
			record('求模板', [{ topic: '后缀数组', reason: '需要模板' }]),
			record('求练习', [{ topic: '后缀数组', reason: '需要练习' }]),
		], knowledgeBase);

		expect(report.pending[0].occurrences).toBe(5);
		expect(report.pending[0].questions).toStrictEqual(['怎么学', '求题目', '求模板']);
		expect(report.pending[0].reasons).toStrictEqual(['需要讲解', '需要题目', '需要模板']);
	});

	it('被知识库覆盖的条目归入 covered，并给出命中项', () => {
		const report = collectKbGaps([
			record('q', [{ topic: '线段树' }, { topic: '输入输出' }, { topic: 'C++' }]),
		], knowledgeBase);

		expect(report.pending.map((entry) => entry.topic)).toStrictEqual([]);
		// 同次数、同时间，按聚簇键的码点序定序（`c` 排在汉字前）
		expect(report.covered.map((entry) => entry.topic)).toStrictEqual(['C++', '线段树', '输入输出']);
		// 精确相等优先于「更宽的词条」：线段树是题单名「线段树专题」的子串，但应命中知识点本身
		expect(report.covered[1].coverage).toStrictEqual({
			id: 'pack-segtree',
			kind: 'pack',
			label: '线段树专题',
			term: '线段树',
		});
		expect(report.covered[2].coverage?.id).toBe('tip-fast-io');
		expect(report.covered[0].coverage?.term).toBe('C++ 关同步放宽输入');
	});

	it('缺口比知识库词条更具体时仍算缺口（反向包含不算覆盖）', () => {
		const report = collectKbGaps([
			record('q', [{ topic: '线段树懒标记' }, { topic: 'dprate 优化进阶' }]),
		], knowledgeBase);

		expect(report.pending.map((entry) => entry.topic)).toStrictEqual([
			'dprate 优化进阶',
			'线段树懒标记',
		]);
		expect(report.covered).toStrictEqual([]);
	});

	it('覆盖判定不误伤：过短的中文词与词中的英文短词都不算命中', () => {
		const report = collectKbGaps([
			record('q', [{ topic: '树' }, { topic: 'dp' }]),
		], knowledgeBase);

		expect(report.pending.map((entry) => entry.topic)).toStrictEqual(['dp', '树']);
		expect(report.covered).toStrictEqual([]);
	});

	it('英文短词落在词边界上才算命中', () => {
		const report = collectKbGaps([record('q', [{ topic: 'dprate' }])], knowledgeBase);

		expect(report.covered).toHaveLength(1);
		expect(report.covered[0].coverage?.term).toBe('dprate 优化');
	});

	it('待补充按出现次数降序，其次按最近出现时间', () => {
		const report = collectKbGaps([
			record('q1', [{ topic: '后缀自动机' }], new Date(2026, 11, 1)),
			record('q2', [{ topic: '后缀自动机' }], new Date(2026, 11, 2)),
			record('q3', [{ topic: '网络流' }], new Date(2026, 11, 9)),
			record('q4', [{ topic: '后缀数组' }], new Date(2026, 11, 8)),
		], knowledgeBase);

		// 后缀自动机 2 次排第一；后两者各 1 次，网络流最近（12-09）排在后缀数组（12-08）前
		expect(report.pending.map((entry) => entry.topic)).toStrictEqual([
			'后缀自动机',
			'网络流',
			'后缀数组',
		]);
	});

	it('空白主题被跳过，不计入 mentions', () => {
		const report = collectKbGaps([
			record('q', [{ topic: '   ' }, { topic: '，，' }, { topic: '网络流' }]),
		], knowledgeBase);

		expect(report.mentions).toBe(1);
		expect(report.pending.map((entry) => entry.topic)).toStrictEqual(['网络流']);
	});

	it('没有缺口时两个列表都为空', () => {
		const report = collectKbGaps([record('q', [])], knowledgeBase);

		expect(report.pending).toStrictEqual([]);
		expect(report.covered).toStrictEqual([]);
		expect(report.mentions).toBe(0);
		expect(report.turnsScanned).toBe(1);
	});
});

describe('renderKbGapMarkdown', () => {
	const generatedAt = new Date(2026, 11, 8, 10, 30, 0);

	it('待补充条目带次数、时间、提问与理由', () => {
		const report = collectKbGaps([
			record('后缀数组怎么学', [{ topic: '后缀数组', reason: '知识库没有讲后缀数组' }], new Date(2026, 11, 5)),
			record('再问一次', [{ topic: '后缀数组' }], new Date(2026, 11, 6)),
		], knowledgeBase);
		const markdown = renderKbGapMarkdown(report, generatedAt);

		expect(markdown).toContain('# 知识库扩容清单');
		expect(markdown).toContain('- 生成时间：2026-12-08 10:30');
		expect(markdown).toContain('共被提到 2 次');
		expect(markdown).toContain('### 1. 后缀数组');
		expect(markdown).toContain('- 被提到 2 次，最近 2026-12-06，最早 2026-12-05');
		expect(markdown).toContain('  - 后缀数组怎么学');
		expect(markdown).toContain('  - 知识库没有讲后缀数组');
		expect(markdown).toContain('docs/kb/tips/');
	});

	it('已覆盖条目列出命中的知识库条目', () => {
		const report = collectKbGaps([record('q', [{ topic: '线段树' }])], knowledgeBase);
		const markdown = renderKbGapMarkdown(report, generatedAt);

		expect(markdown).toContain('- 线段树（1 次）→ 命中题单「线段树专题」中的「线段树」');
	});

	it('空清单给出占位而不是空小节', () => {
		const markdown = renderKbGapMarkdown(collectKbGaps([], knowledgeBase), generatedAt);

		expect(markdown).toContain('## 待补充\n\n（暂无）');
		expect(markdown).toContain('## 已覆盖\n\n（暂无）');
	});
});

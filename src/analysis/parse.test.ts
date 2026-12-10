import { describe, expect, it } from 'vitest';
import type { AnalysisCandidate, AnalysisResult } from '../domain/analysis';
import {
	parseAnalysisResult,
	parseAnalysisResultJson,
	parseAnalysisResultStructure,
} from './parse';

const candidates = new Map<string, AnalysisCandidate>([
	[
		'Luogu/P4779',
		{
			problem: {
				platform: 'Luogu',
				id: 'P4779',
				name: '【模板】单源最短路径（标准版）',
				difficulty: 3,
				tags: [],
			},
			source: 'pack-luogu-lyj-06-graph',
			sourceKind: 'kb-pack',
		},
	],
	[
		'Luogu/P1001',
		{
			problem: { platform: 'Luogu', id: 'P1001', name: 'A+B Problem', difficulty: 1, tags: [] },
			source: 'submission',
			sourceKind: 'submission',
		},
	],
]);

/** 落库形态：题目名、难度与来源都是本地写下的 */
const stored: AnalysisResult = {
	summary: '近期 AC 率稳定，但 WA 集中在图论题。',
	suggestions: [
		{
			category: '巩固旧知识点',
			title: '复习最短路',
			detail: '重点复习 Dijkstra 的堆优化写法。',
			relatedProblems: [
				{
					platform: 'Luogu',
					id: 'P4779',
					name: '【模板】单源最短路径（标准版）',
					difficulty: 3,
					source: 'pack-luogu-lyj-06-graph',
					reason: '练熟堆优化 Dijkstra 的写法',
				},
			],
			basis: 'WA 记录集中在图论题，最近 10 次提交中 4 次为 WA。',
		},
	],
	followUp: [
		{
			suggestionRef: '复习最短路',
			status: 'in-progress',
			comments: '已经开始复习，但还没有完成模板题。',
		},
	],
};

describe('parseAnalysisResultStructure（落库形态，不做白名单）', () => {
	it('解析完整结果并原样返回', () => {
		expect(parseAnalysisResultStructure(stored)).toStrictEqual(stored);
	});

	it('未收录或缺失的 category 落为 other', () => {
		const parsed = parseAnalysisResultStructure({
			summary: '总结',
			suggestions: [
				{ title: '建议', relatedProblems: [], basis: '依据', category: '未知分类' },
				{ title: '另一条', relatedProblems: [], basis: '依据' },
			],
		});

		expect(parsed.suggestions.map((item) => item.category)).toStrictEqual(['other', 'other']);
	});

	it('省略可选的 detail 与 followUp', () => {
		expect(parseAnalysisResultStructure({
			summary: '总结',
			suggestions: [
				{
					category: 'other',
					title: '建议',
					relatedProblems: [],
					basis: '依据',
				},
			],
		})).toStrictEqual({
			summary: '总结',
			suggestions: [
				{
					category: 'other',
					title: '建议',
					relatedProblems: [],
					basis: '依据',
				},
			],
		});
	});

	it('relatedProblems 缺失时默认为空数组', () => {
		const parsed = parseAnalysisResultStructure({
			summary: '总结',
			suggestions: [{ category: 'other', title: '建议', basis: '依据' }],
		});

		expect(parsed.suggestions[0].relatedProblems).toStrictEqual([]);
	});

	it('拒绝非法的 followUp.status', () => {
		expect(() => parseAnalysisResultStructure({
			...stored,
			followUp: [
				{ suggestionRef: '复习最短路', status: 'unknown', comments: '点评' },
			],
		})).toThrow(/followUp\[0\]\.status/);
	});

	it('拒绝非法的题目平台与缺失的来源', () => {
		expect(() => parseAnalysisResultStructure({
			...stored,
			suggestions: [
				{
					...stored.suggestions[0],
					relatedProblems: [
						{ platform: 'unknown', id: 'P1', name: '题目', difficulty: null, source: 'x', reason: '' },
					],
				},
			],
		})).toThrow(/relatedProblems\[0\]/);

		expect(() => parseAnalysisResultStructure({
			...stored,
			suggestions: [
				{
					...stored.suggestions[0],
					relatedProblems: [
						{ platform: 'Luogu', id: 'P1', name: '题目', difficulty: null, reason: '' },
					],
				},
			],
		})).toThrow(/relatedProblems\[0\]\.source/);
	});

	it('拒绝缺少 suggestions 的结果', () => {
		expect(() => parseAnalysisResultStructure({ summary: '总结' }))
			.toThrow(/suggestions/);
	});
});

describe('parseAnalysisResult（模型输出 + 白名单）', () => {
	it('命中候选集时回填题目名、难度与来源，忽略模型自报的值', () => {
		const { result, rejected } = parseAnalysisResult({
			summary: '总结',
			suggestions: [
				{
					category: '巩固旧知识点',
					title: '复习最短路',
					relatedProblems: [
						{
							platform: 'Luogu',
							id: 'P4779',
							reason: '练熟堆优化 Dijkstra',
							// 模型不该输出这三项，写了也会被覆盖
							name: '模型编的题目名',
							difficulty: 9,
							source: 'pack-made-up',
						},
					],
					basis: '依据',
				},
			],
		}, { candidates });

		expect(rejected).toStrictEqual([]);
		expect(result.suggestions[0].relatedProblems).toStrictEqual([
			{
				platform: 'Luogu',
				id: 'P4779',
				name: '【模板】单源最短路径（标准版）',
				difficulty: 3,
				source: 'pack-luogu-lyj-06-graph',
				reason: '练熟堆优化 Dijkstra',
			},
		]);
	});

	it('编造的题号只剔除该条，其余建议照常保留', () => {
		const { result, rejected } = parseAnalysisResult({
			summary: '总结',
			suggestions: [
				{
					category: 'other',
					title: '有编造题号的一条',
					relatedProblems: [
						{ platform: 'Luogu', id: 'P9999', reason: '不存在的题' },
						{ platform: 'Luogu', id: 'P1001', reason: '存在的题' },
					],
					basis: '依据',
				},
				{
					category: 'other',
					title: '完全没有题号的一条',
					relatedProblems: [],
					basis: '依据',
				},
			],
		}, { candidates });

		expect(rejected).toStrictEqual([
			{ key: 'Luogu/P9999', reason: '不在本次注入的候选题目内' },
		]);
		expect(result.suggestions[0].relatedProblems.map((item) => item.id)).toStrictEqual(['P1001']);
		expect(result.suggestions).toHaveLength(2);
	});

	it('同一条建议里重复的题号只保留一次', () => {
		const { result, rejected } = parseAnalysisResult({
			summary: '总结',
			suggestions: [
				{
					category: 'other',
					title: '建议',
					relatedProblems: [
						{ platform: 'Luogu', id: 'P1001', reason: '第一次' },
						{ platform: 'Luogu', id: 'P1001', reason: '第二次' },
					],
					basis: '依据',
				},
			],
		}, { candidates });

		expect(rejected).toStrictEqual([]);
		expect(result.suggestions[0].relatedProblems).toHaveLength(1);
		expect(result.suggestions[0].relatedProblems[0].reason).toBe('第一次');
	});

	it('模型没给 reason 时落为空串，不因此失败', () => {
		const { result } = parseAnalysisResult({
			summary: '总结',
			suggestions: [
				{
					category: 'other',
					title: '建议',
					relatedProblems: [{ platform: 'Luogu', id: 'P1001' }],
					basis: '依据',
				},
			],
		}, { candidates });

		expect(result.suggestions[0].relatedProblems[0].reason).toBe('');
	});

	it('结构不合法仍然整次失败', () => {
		expect(() => parseAnalysisResult({
			summary: '总结',
			suggestions: [
				{
					category: 'other',
					title: '建议',
					relatedProblems: [{ platform: 'unknown', id: 'P1' }],
					basis: '依据',
				},
			],
		}, { candidates })).toThrow(/relatedProblems\[0\]\.platform/);

		expect(() => parseAnalysisResult({
			summary: '总结',
			suggestions: [{ category: 'other', basis: '依据' }],
		}, { candidates })).toThrow(/suggestions\[0\]\.title/);
	});
});

describe('parseAnalysisResultJson', () => {
	const text = JSON.stringify({
		summary: '总结',
		suggestions: [
			{
				category: 'other',
				title: '建议',
				relatedProblems: [{ platform: 'Luogu', id: 'P1001', reason: '练手' }],
				basis: '依据',
			},
		],
	});

	it('解析纯 JSON 文本', () => {
		const { result } = parseAnalysisResultJson(text, { candidates });

		expect(result.suggestions[0].relatedProblems[0].name).toBe('A+B Problem');
	});

	it('解析 Markdown JSON 代码块', () => {
		const { result } = parseAnalysisResultJson('```json\n' + text + '\n```', { candidates });

		expect(result.summary).toBe('总结');
	});

	it('拒绝非法 JSON 文本', () => {
		expect(() => parseAnalysisResultJson('{', { candidates }))
			.toThrow('分析结果不是有效的 JSON');
	});
});

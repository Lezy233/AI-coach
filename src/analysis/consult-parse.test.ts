import { describe, expect, it } from 'vitest';
import type { ConsultCandidate } from '../domain/consult';
import { consultProblemKey, parseConsultResult, parseConsultResultJson } from './consult-parse';

const candidates = new Map<string, ConsultCandidate>([
	[
		'Luogu/P3372',
		{
			problem: { platform: 'Luogu', id: 'P3372', name: '线段树模板', difficulty: 5, tags: [] },
			source: 'pack-segment-tree',
			sourceKind: 'kb-pack',
		},
	],
	[
		'Luogu/P1001',
		{
			problem: { platform: 'Luogu', id: 'P1001', name: 'A+B Problem', difficulty: 1, tags: [] },
			source: 'list-local',
			sourceKind: 'list',
		},
	],
]);

const kbIds = new Map<string, 'tip' | 'pack'>([
	['tip-segment-tree', 'tip'],
	['pack-segment-tree', 'pack'],
]);

const options = { candidates, kbIds };

describe('parseConsultResult', () => {
	it('候选集内的题目被接受，并由本地回填名称、难度与来源', () => {
		const { result, rejected } = parseConsultResult(
			{
				reply: '先做模板题。',
				problems: [
					{
						platform: 'Luogu',
						id: 'P3372',
						// 模型不该有这些字段；即使给了也必须被本地覆盖
						name: '模型编的题目名',
						difficulty: 1,
						source: 'pack-made-up',
						reason: '练区间修改',
					},
				],
			},
			options,
		);

		expect(rejected).toStrictEqual([]);
		expect(result.reply).toBe('先做模板题。');
		expect(result.problems).toStrictEqual([
			{
				platform: 'Luogu',
				id: 'P3372',
				name: '线段树模板',
				difficulty: 5,
				source: 'pack-segment-tree',
				reason: '练区间修改',
			},
		]);
	});

	it('候选集外的题目被剔除并记录，回复正文照常保留', () => {
		const { result, rejected } = parseConsultResult(
			{
				reply: '这道题不存在，但正文仍然有用。',
				problems: [
					{ platform: 'Luogu', id: 'P3372', reason: '合法' },
					{ platform: 'Luogu', id: 'P9999', reason: '编出来的' },
				],
			},
			options,
		);

		expect(result.problems.map((problem) => problem.id)).toStrictEqual(['P3372']);
		expect(rejected).toStrictEqual([
			{ kind: 'problem', key: 'Luogu/P9999', reason: '不在本次注入的候选题目内' },
		]);
		expect(result.reply).toBe('这道题不存在，但正文仍然有用。');
	});

	it('重复题目只保留第一条', () => {
		const { result } = parseConsultResult(
			{
				reply: '重复推荐。',
				problems: [
					{ platform: 'Luogu', id: 'P3372', reason: '第一条' },
					{ platform: 'Luogu', id: 'P3372', reason: '第二条' },
				],
			},
			options,
		);

		expect(result.problems).toHaveLength(1);
		expect(result.problems[0].reason).toBe('第一条');
	});

	it('知识库引用的类型由本地判定，不存在的 id 被剔除', () => {
		const { result, rejected } = parseConsultResult(
			{
				reply: '引用两条。',
				kbRefs: [
					{ id: 'pack-segment-tree', note: '题单' },
					{ id: 'tip-segment-tree', note: '技巧' },
					{ id: 'pack-not-exist', note: '编的' },
					// 模型声明的 kind 不被信任
					{ id: 'tip-segment-tree', kind: 'pack', note: '重复' },
				],
			},
			options,
		);

		expect(result.kbRefs).toStrictEqual([
			{ id: 'pack-segment-tree', kind: 'pack', note: '题单' },
			{ id: 'tip-segment-tree', kind: 'tip', note: '技巧' },
		]);
		expect(rejected).toStrictEqual([
			{ kind: 'kbRef', key: 'pack-not-exist', reason: '不是本次注入的知识库条目 id' },
		]);
	});

	it('缺省的可选数组视为空，gaps 原样保留', () => {
		const { result } = parseConsultResult({ reply: '只有正文。' }, options);

		expect(result).toStrictEqual({
			reply: '只有正文。',
			problems: [],
			kbRefs: [],
			gaps: [],
		});

		const withGaps = parseConsultResult(
			{
				reply: '知识库没覆盖。',
				gaps: [{ topic: '可持久化线段树', reason: '用户问的是这个' }],
			},
			options,
		);

		expect(withGaps.result.gaps).toStrictEqual([
			{ topic: '可持久化线段树', reason: '用户问的是这个' },
		]);
	});

	it('结构不合法直接抛错，而不是静默丢弃', () => {
		expect(() => parseConsultResult('不是对象', options)).toThrow('咨询结果必须是对象');
		expect(() => parseConsultResult({}, options)).toThrow('reply');
		expect(() => parseConsultResult({ reply: '' }, options)).toThrow('reply');
		expect(() =>
			parseConsultResult({ reply: 'x', problems: [{ platform: '洛谷', id: 'P1' }] }, options),
		).toThrow('problems[0].platform');
		expect(() =>
			parseConsultResult({ reply: 'x', problems: [{ platform: 'Luogu' }] }, options),
		).toThrow('problems[0].id');
		expect(() => parseConsultResult({ reply: 'x', problems: 'P3372' }, options)).toThrow(
			'problems',
		);
		expect(() =>
			parseConsultResult({ reply: 'x', gaps: [{ reason: '缺 topic' }] }, options),
		).toThrow('gaps[0].topic');
	});

	it('候选键与知识库检索层同口径', () => {
		expect(consultProblemKey({ platform: 'Luogu', id: 'P3372' })).toBe('Luogu/P3372');
	});
});

describe('parseConsultResultJson', () => {
	it('容忍 ```json 围栏与前后夹带的说明文字', () => {
		const { result } = parseConsultResultJson(
			'好的，结果如下：\n```json\n{"reply":"正文"}\n```\n以上。',
			options,
		);

		expect(result.reply).toBe('正文');
	});

	it('不是 JSON 时抛错', () => {
		expect(() => parseConsultResultJson('模型直接回了文本', options)).toThrow(
			'咨询结果不是有效的 JSON',
		);
	});
});

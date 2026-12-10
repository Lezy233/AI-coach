import { describe, expect, it } from 'vitest';
import { computeKbVersion, parseKnowledgeBase, type KnowledgeBase } from './kb';

function makeKb(): KnowledgeBase {
	return {
		tips: [
			{ id: 'tip-b', title: '技巧 B', body: '正文 B', tags: ['调试'] },
			{ id: 'tip-a', title: '技巧 A', body: '正文 A', tags: [] },
		],
		packs: [
			{
				id: 'pack-a',
				name: '题单 A',
				description: '描述 A',
				tags: ['入门'],
				problems: [
					{
						platform: 'Luogu',
						id: 'P1001',
						name: 'A+B Problem',
						difficulty: 1,
						tags: [],
						topics: ['顺序结构'],
					},
					{
						platform: 'Luogu',
						id: 'P1002',
						name: '',
						difficulty: null,
						tags: [],
						topics: [],
					},
				],
			},
		],
	};
}

describe('parseKnowledgeBase', () => {
	it('接受合法知识库，并把短字段按 trim 规范化', () => {
		const parsed = parseKnowledgeBase({
			tips: [{ id: ' tip-a ', title: ' 技巧 ', body: ' 正文 ', tags: [' 调试 '] }],
			packs: [
				{
					id: 'pack-a',
					name: '题单',
					description: '',
					tags: [],
					problems: [
						{
							platform: 'Codeforces',
							id: '1234B',
							name: 'Set of Strangers',
							difficulty: 2,
							topics: ['贪心'],
						},
					],
				},
			],
		});

		expect(parsed).toStrictEqual({
			tips: [{ id: 'tip-a', title: '技巧', body: '正文', tags: ['调试'] }],
			packs: [
				{
					id: 'pack-a',
					name: '题单',
					description: '',
					tags: [],
					problems: [
						{
							platform: 'Codeforces',
							id: '1234B',
							name: 'Set of Strangers',
							difficulty: 2,
							tags: [],
							topics: ['贪心'],
						},
					],
				},
			],
		});
	});

	it('空知识库是合法值', () => {
		expect(parseKnowledgeBase({ tips: [], packs: [] })).toStrictEqual({
			tips: [],
			packs: [],
		});
	});

	const invalidCases: { label: string; raw: unknown; pattern: RegExp }[] = [
		{
			label: '根不是对象',
			raw: null,
			pattern: /知识库的根对象必须是对象/,
		},
		{
			label: 'tips 不是数组',
			raw: { tips: {}, packs: [] },
			pattern: /知识库的tips必须是数组/,
		},
		{
			label: 'packs 缺失',
			raw: { tips: [] },
			pattern: /知识库的packs必须是数组/,
		},
		{
			label: '技巧缺 body（错误信息带下标与 id）',
			raw: { tips: [{ id: 'tip-a', title: '标题', tags: [] }], packs: [] },
			pattern: /tips\[0\]（id="tip-a"）\.body必须是字符串/,
		},
		{
			label: '技巧标题为空白',
			raw: { tips: [{ id: 'tip-a', title: '   ', body: '正文', tags: [] }], packs: [] },
			pattern: /tips\[0\]（id="tip-a"）\.title不能是空白/,
		},
		{
			label: '标签混入非字符串',
			raw: { tips: [{ id: 'tip-a', title: '标题', body: '正文', tags: ['调试', 1] }], packs: [] },
			pattern: /tips\[0\]（id="tip-a"）\.tags\[1\]必须是非空字符串/,
		},
		{
			label: '平台非法',
			raw: {
				tips: [],
				packs: [
					{
						id: 'pack-a',
						name: '题单',
						description: '',
						tags: [],
						problems: [{ platform: 'NoSuch', id: 'X1', name: '', difficulty: null, topics: [] }],
					},
				],
			},
			pattern: /packs\[0\]（id="pack-a"）\.problems\[0\]（id="X1"）\.platform不是合法平台/,
		},
		{
			label: '难度非整数',
			raw: {
				tips: [],
				packs: [
					{
						id: 'pack-a',
						name: '题单',
						description: '',
						tags: [],
						problems: [{ platform: 'Luogu', id: 'P1001', name: '', difficulty: 1.5, topics: [] }],
					},
				],
			},
			pattern: /difficulty必须是整数或 null/,
		},
		{
			label: '题单描述类型错误',
			raw: {
				tips: [],
				packs: [{ id: 'pack-a', name: '题单', description: 1, tags: [], problems: [] }],
			},
			pattern: /packs\[0\]（id="pack-a"）\.description必须是字符串/,
		},
		{
			label: '技巧 id 重复',
			raw: {
				tips: [
					{ id: 'tip-a', title: '一', body: '正文', tags: [] },
					{ id: 'tip-a', title: '二', body: '正文', tags: [] },
				],
				packs: [],
			},
			pattern: /知识库的tips存在重复 id "tip-a"/,
		},
		{
			label: '题单 id 重复',
			raw: {
				tips: [],
				packs: [
					{ id: 'pack-a', name: '题单一', description: '', tags: [], problems: [] },
					{ id: 'pack-a', name: '题单二', description: '', tags: [], problems: [] },
				],
			},
			pattern: /知识库的packs存在重复 id "pack-a"/,
		},
		{
			label: '同一题单重复收录题目',
			raw: {
				tips: [],
				packs: [
					{
						id: 'pack-a',
						name: '题单',
						description: '',
						tags: [],
						problems: [
							{ platform: 'Luogu', id: 'P1001', name: '', difficulty: null, topics: [] },
							{ platform: 'Luogu', id: 'P1001', name: '', difficulty: null, topics: ['模拟'] },
						],
					},
				],
			},
			pattern: /packs\[0\]（id="pack-a"）重复收录题目 Luogu\/P1001/,
		},
	];

	for (const { label, raw, pattern } of invalidCases) {
		it(`非法数据直接报错：${label}`, () => {
			expect(() => parseKnowledgeBase(raw)).toThrow(pattern);
		});
	}
});

describe('computeKbVersion', () => {
	it('输出定长十六进制，且对同一内容稳定', () => {
		const version = computeKbVersion(makeKb());

		expect(version).toMatch(/^[0-9a-f]{16}$/);
		expect(computeKbVersion(makeKb())).toBe(version);
	});

	it('任何条目内容变化都会改变哈希', () => {
		const base = makeKb();
		const baseVersion = computeKbVersion(base);

		const mutations: { label: string; kb: KnowledgeBase }[] = [
			{
				label: '技巧正文',
				kb: {
					...base,
					tips: [{ ...base.tips[0], body: '正文 B 改' }, base.tips[1]],
				},
			},
			{
				label: '技巧标题',
				kb: {
					...base,
					tips: [{ ...base.tips[0], title: '技巧 B 改' }, base.tips[1]],
				},
			},
			{
				label: '技巧标签',
				kb: {
					...base,
					tips: [{ ...base.tips[0], tags: ['调试', '边界'] }, base.tips[1]],
				},
			},
			{
				label: '题单描述',
				kb: {
					...base,
					packs: [{ ...base.packs[0], description: '描述 B' }],
				},
			},
			{
				label: '题目知识点',
				kb: {
					...base,
					packs: [
						{
							...base.packs[0],
							problems: [
								{ ...base.packs[0].problems[0], topics: ['顺序结构', '模拟'] },
								base.packs[0].problems[1],
							],
						},
					],
				},
			},
			{
				label: '题目名',
				kb: {
					...base,
					packs: [
						{
							...base.packs[0],
							problems: [
								{ ...base.packs[0].problems[0], name: 'A+B Problem 改' },
								base.packs[0].problems[1],
							],
						},
					],
				},
			},
			{
				label: '条目数量',
				kb: { ...base, tips: base.tips.slice(0, 1) },
			},
		];

		for (const { label, kb } of mutations) {
			expect(computeKbVersion(kb), label).not.toBe(baseVersion);
		}
	});

	it('条目书写顺序不影响哈希', () => {
		const base = makeKb();
		const reordered: KnowledgeBase = {
			tips: [base.tips[1], base.tips[0]],
			packs: base.packs,
		};

		expect(computeKbVersion(reordered)).toBe(computeKbVersion(base));
	});
});

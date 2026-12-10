import { describe, expect, it } from 'vitest';
import { parsePastedProblems } from './list-parse';

describe('parsePastedProblems', () => {
	it('识别裸题号、洛谷 URL 与 Codeforces URL，并忽略无题号行', () => {
		const result = parsePastedProblems(
			[
				'P1001 https://www.luogu.com.cn/problem/P1002 P1001 今天天气不错',
				'https://codeforces.com/problemset/problem/1234/B',
				'今天天气不错',
			].join('\n'),
		);

		expect(result.problems).toStrictEqual([
			{ platform: 'Luogu', id: 'P1001', name: '', difficulty: null, tags: [] },
			{ platform: 'Luogu', id: 'P1002', name: '', difficulty: null, tags: [] },
			{ platform: 'Codeforces', id: '1234B', name: '', difficulty: null, tags: [] },
		]);
		expect(result.ignoredLines).toStrictEqual(['今天天气不错']);
	});

	it('Codeforces 比赛 URL 与 problemset URL 归一为同一题并去重', () => {
		const result = parsePastedProblems(
			[
				'https://codeforces.com/problemset/problem/1234/B',
				'codeforces.com/contest/1234/problem/b',
			].join('\n'),
		);

		expect(result.problems).toStrictEqual([
			{ platform: 'Codeforces', id: '1234B', name: '', difficulty: null, tags: [] },
		]);
		expect(result.ignoredLines).toStrictEqual([]);
	});

	it('一行多题按书写顺序返回，裸题号大小写归一', () => {
		const result = parsePastedProblems('p1001 P1002 与 P1003 一起');

		expect(result.problems.map(({ id }) => id)).toStrictEqual([
			'P1001',
			'P1002',
			'P1003',
		]);
	});

	it('跨行重复的同一题只在首次出现处保留一次', () => {
		const result = parsePastedProblems(
			[
				'https://www.luogu.com.cn/problem/P1001',
				'P1001',
			].join('\n'),
		);

		expect(result.problems).toHaveLength(1);
		expect(result.problems[0].id).toBe('P1001');
	});

	it('空文本与纯空白行不产生题目，也不计入 ignoredLines', () => {
		expect(parsePastedProblems('')).toStrictEqual({
			problems: [],
			ignoredLines: [],
		});
		expect(parsePastedProblems('  \n\t\n')).toStrictEqual({
			problems: [],
			ignoredLines: [],
		});
	});

	it('整行都无法识别时原样保留文本（含首尾空白）', () => {
		const result = parsePastedProblems('  今天天气不错  ');

		expect(result.problems).toStrictEqual([]);
		expect(result.ignoredLines).toStrictEqual(['  今天天气不错  ']);
	});

	it('不把紧邻字母数字的片段误判为题号', () => {
		const result = parsePastedProblems('XP1001 与 P1001X');

		expect(result.problems).toStrictEqual([]);
		expect(result.ignoredLines).toStrictEqual(['XP1001 与 P1001X']);
	});

	it('非字符串输入直接报错', () => {
		// @ts-expect-error 故意传入非法类型，验证运行时守卫
		expect(() => parsePastedProblems(null)).toThrow(TypeError);
	});
});

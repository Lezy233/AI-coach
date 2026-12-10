import { describe, expect, it } from 'vitest';
import { computeKbVersion } from '../domain/kb';
import { isPlatform } from '../domain/platform';
import { KB_VERSION, knowledgeBase } from './index';

describe('内置知识库', () => {
	it('种子数据通过守卫：5 条技巧 + 10 个《算法竞赛》题单', () => {
		expect(knowledgeBase.tips).toHaveLength(5);
		expect(knowledgeBase.packs).toHaveLength(10);

		// 题单按 id 匹配，重复会让注入 prompt 时取到不确定的一条
		const ids = knowledgeBase.packs.map((pack) => pack.id);

		expect(new Set(ids).size).toBe(ids.length);

		for (const pack of knowledgeBase.packs) {
			expect(pack.description).not.toBe('');
			expect(pack.tags.length).toBeGreaterThan(0);
			expect(pack.problems.length).toBeGreaterThan(0);

			for (const problem of pack.problems) {
				expect(isPlatform(problem.platform)).toBe(true);
				expect(problem.id).not.toBe('');
				expect(problem.topics.length).toBeGreaterThan(0);
			}
		}
	});

	it('技巧由 docs/kb/tips 的 markdown 解析而来，标题与正文原样保留', () => {
		const ids = knowledgeBase.tips.map((tip) => tip.id);

		expect(ids).toStrictEqual([
			'tip-contest-reading',
			'tip-cpp-sugar',
			'tip-fast-io',
			'tip-python-sugar',
			'tip-wa-checklist',
		]);

		for (const tip of knowledgeBase.tips) {
			expect(tip.title).not.toBe('');
			expect(tip.body).not.toBe('');
			expect(tip.tags.length).toBeGreaterThan(0);
		}

		const fastIo = knowledgeBase.tips.find((tip) => tip.id === 'tip-fast-io');

		expect(fastIo?.title).toContain('IO');
		expect(fastIo?.body).toContain('```cpp');
		expect(fastIo?.body).toContain('std::cin.tie(nullptr)->sync_with_stdio(false);');

		const pythonSugar = knowledgeBase.tips.find((tip) => tip.id === 'tip-python-sugar');

		expect(pythonSugar?.tags).toContain('PyPy');
		expect(pythonSugar?.body).toContain('sys.stdin.buffer.read().split()');
	});

	it('题单由 docs/kb/packs 的 markdown 解析而来，列映射正确', () => {
		const basicDs = knowledgeBase.packs.find((pack) => pack.id === 'pack-luogu-lyj-01-basic-ds');

		if (basicDs === undefined) {
			throw new Error('缺少 pack-luogu-lyj-01-basic-ds');
		}

		expect(basicDs.name).toBe('基础数据结构 - 罗勇军《算法竞赛》');

		const first = basicDs.problems[0];

		expect(first).toStrictEqual({
			platform: 'Luogu',
			id: 'P1996',
			name: '约瑟夫问题',
			difficulty: 2,
			tags: [],
			topics: ['模拟', '树状数组', '队列', '链表'],
		});
	});

	it('罗勇军《算法竞赛》题单按章分包，题目全部来自洛谷且知识点非空', () => {
		const bookPacks = knowledgeBase.packs.filter((pack) => pack.id.startsWith('pack-luogu-lyj-'));

		expect(bookPacks.map((pack) => pack.id)).toStrictEqual([
			'pack-luogu-lyj-01-basic-ds',
			'pack-luogu-lyj-02-basic-algo',
			'pack-luogu-lyj-03-search',
			'pack-luogu-lyj-04-advanced-ds',
			'pack-luogu-lyj-05-dp',
			'pack-luogu-lyj-06-number-theory',
			'pack-luogu-lyj-07-combinatorics',
			'pack-luogu-lyj-08-geometry',
			'pack-luogu-lyj-09-string',
			'pack-luogu-lyj-10-graph',
		]);

		let total = 0;

		for (const pack of bookPacks) {
			expect(pack.description).not.toBe('');
			expect(pack.tags).toContain('罗勇军');

			// 知识点为空会让教练无法按薄弱点匹配题单，因此每条题都必须有
			for (const problem of pack.problems) {
				expect(problem.platform).toBe('Luogu');
				expect(problem.id).not.toBe('');
				expect(problem.name).not.toBe('');
				expect(problem.difficulty).not.toBeNull();
				expect(problem.topics.length).toBeGreaterThan(0);
			}

			total += pack.problems.length;
		}

		expect(total).toBe(696);
	});

	it('KB_VERSION 是模块加载时算好的定长哈希', () => {
		expect(KB_VERSION).toBe(computeKbVersion(knowledgeBase));
		expect(KB_VERSION).toMatch(/^[0-9a-f]{16}$/);
	});
});

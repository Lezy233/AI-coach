import { describe, expect, it } from 'vitest';
import { computeKbVersion } from '../domain/kb';
import { isPlatform } from '../domain/platform';
import { KB_VERSION, knowledgeBase } from './index';

describe('内置知识库', () => {
	it('种子数据通过守卫：5 条技巧 + 1 个 5 题入门包', () => {
		expect(knowledgeBase.tips).toHaveLength(5);
		expect(knowledgeBase.packs).toHaveLength(1);

		const [introPack] = knowledgeBase.packs;

		expect(introPack.id).toBe('pack-luogu-intro');
		expect(introPack.name).toBe('洛谷入门五题');
		expect(introPack.description).not.toBe('');
		expect(introPack.tags).toContain('入门');
		expect(introPack.problems).toHaveLength(5);

		for (const problem of introPack.problems) {
			expect(isPlatform(problem.platform)).toBe(true);
			expect(problem.id).not.toBe('');
			expect(problem.topics.length).toBeGreaterThan(0);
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
		const [introPack] = knowledgeBase.packs;
		const first = introPack.problems[0];

		expect(first).toStrictEqual({
			platform: 'Luogu',
			id: 'P1001',
			name: 'A+B Problem',
			difficulty: 1,
			topics: ['顺序结构', '输入输出'],
		});
	});

	it('KB_VERSION 是模块加载时算好的定长哈希', () => {
		expect(KB_VERSION).toBe(computeKbVersion(knowledgeBase));
		expect(KB_VERSION).toMatch(/^[0-9a-f]{16}$/);
	});
});

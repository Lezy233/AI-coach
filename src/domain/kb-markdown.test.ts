import { describe, expect, it } from 'vitest';
import { parsePackMarkdown, parseTipMarkdown } from './kb-markdown';

const VALID_DOC = `# 洛谷入门五题

- id: pack-luogu-intro
- description: 面向刚开始刷题的顺序结构与循环练习。
- tag: 入门, 洛谷

## 题目

| 平台 | 题号 | 题目 | 难度 | 知识点 |
| --- | --- | --- | --- | --- |
| Luogu | P1001 | A+B Problem | 1 | 顺序结构, 输入输出 |
| Codeforces | 1234B |  |  |  |
`;

describe('parsePackMarkdown', () => {
	it('解析标题、元信息与题目表', () => {
		const pack = parsePackMarkdown(VALID_DOC, 'docs/kb/packs/x.md');

		expect(pack).toStrictEqual({
			id: 'pack-luogu-intro',
			name: '洛谷入门五题',
			description: '面向刚开始刷题的顺序结构与循环练习。',
			tags: ['入门', '洛谷'],
			problems: [
				{
					platform: 'Luogu',
					id: 'P1001',
					name: 'A+B Problem',
					difficulty: 1,
					topics: ['顺序结构', '输入输出'],
				},
				{
					platform: 'Codeforces',
					id: '1234B',
					name: '',
					difficulty: null,
					topics: [],
				},
			],
		});
	});

	it('容忍 CRLF、BOM、多余空行与省略的分隔行', () => {
		const markdown = `\uFEFF# 题单\r\n\r\n\r\n- id: pack-a\r\n- tag：入门、模拟\r\n\r\n## 题目\r\n| 平台 | 题号 | 题目 | 难度 | 知识点 |\r\n| Luogu | P1001 | A+B Problem | 1 | 模拟 |\r\n`;

		const pack = parsePackMarkdown(markdown, 'docs/kb/packs/a.md');

		expect(pack.id).toBe('pack-a');
		expect(pack.tags).toStrictEqual(['入门', '模拟']);
		expect(pack.description).toBe('');
		expect(pack.problems).toHaveLength(1);
	});

	const invalidCases: { label: string; markdown: string; pattern: RegExp }[] = [
		{
			label: '空文档',
			markdown: '   \n\n',
			pattern: /文档是空的/,
		},
		{
			label: '缺少一级标题',
			markdown: '- id: pack-a\n',
			pattern: /必须以一级标题/,
		},
		{
			label: '未知元信息字段',
			markdown: '# 题单\n\n- 作者: 某人\n\n## 题目\n',
			pattern: /未知元信息字段「作者」/,
		},
		{
			label: '元信息格式错误',
			markdown: '# 题单\n\n这一行是散文\n\n## 题目\n',
			pattern: /无法识别的元信息行/,
		},
		{
			label: '缺 id（报错带文件名）',
			markdown: '# 题单\n\n- tag: 入门\n\n## 题目\n| 平台 | 题号 | 题目 | 难度 | 知识点 |\n| Luogu | P1001 | A | 1 | 模拟 |\n',
			pattern: /知识包文档 docs\/kb\/packs\/x\.md 缺少元信息「- id: \.\.\.」/,
		},
		{
			label: '缺少题目小节',
			markdown: '# 题单\n\n- id: pack-a\n- tag: 入门\n',
			pattern: /缺少「## 题目」小节/,
		},
		{
			label: '未知小节',
			markdown: '# 题单\n\n- id: pack-a\n- tag: 入门\n\n## 题解\n',
			pattern: /未知小节「## 题解」/,
		},
		{
			label: '表头不符',
			markdown: '# 题单\n\n- id: pack-a\n- tag: 入门\n\n## 题目\n| 平台 | 题号 | 难度 | 知识点 |\n| Luogu | P1001 | 1 | 模拟 |\n',
			pattern: /表头必须是「\| 平台 \| 题号 \| 题目 \| 难度 \| 知识点 \|」/,
		},
		{
			label: '表格没有题目行',
			markdown: '# 题单\n\n- id: pack-a\n- tag: 入门\n\n## 题目\n| 平台 | 题号 | 题目 | 难度 | 知识点 |\n| --- | --- | --- | --- | --- |\n',
			pattern: /题目表格没有任何题目行/,
		},
		{
			label: '难度非整数',
			markdown: '# 题单\n\n- id: pack-a\n- tag: 入门\n\n## 题目\n| 平台 | 题号 | 题目 | 难度 | 知识点 |\n| Luogu | P1001 | A | 入门 | 模拟 |\n',
			pattern: /难度必须是整数或留空/,
		},
		{
			label: '列数不符',
			markdown: '# 题单\n\n- id: pack-a\n- tag: 入门\n\n## 题目\n| 平台 | 题号 | 题目 | 难度 | 知识点 |\n| Luogu | P1001 | A | 1 |\n',
			pattern: /表格列数应为 5/,
		},
		{
			label: '标签为空',
			markdown: '# 题单\n\n- id: pack-a\n- tag: , ,\n\n## 题目\n| 平台 | 题号 | 题目 | 难度 | 知识点 |\n| Luogu | P1001 | A | 1 | 模拟 |\n',
			pattern: /元信息「tag」至少需要一个标签/,
		},
		{
			label: '非法平台交给字段守卫报错',
			markdown: '# 题单\n\n- id: pack-a\n- tag: 入门\n\n## 题目\n| 平台 | 题号 | 题目 | 难度 | 知识点 |\n| NoSuch | X1 | A | 1 | 模拟 |\n',
			pattern: /docs\/kb\/packs\/x\.md.*\.problems\[0\].*\.platform不是合法平台/,
		},
		{
			label: '同题重复收录',
			markdown: '# 题单\n\n- id: pack-a\n- tag: 入门\n\n## 题目\n| 平台 | 题号 | 题目 | 难度 | 知识点 |\n| Luogu | P1001 | A | 1 | 模拟 |\n| Luogu | P1001 | A | 1 | 模拟 |\n',
			pattern: /重复收录题目 Luogu\/P1001/,
		},
	];

	for (const { label, markdown, pattern } of invalidCases) {
		it(`非法文档直接报错：${label}`, () => {
			expect(() => parsePackMarkdown(markdown, 'docs/kb/packs/x.md')).toThrow(pattern);
		});
	}
});

const TIP_DOC = `# 关同步放宽输入

- id: tip-fast-io
- tag: C++, 常数优化

在 main 开头关同步。

\`\`\`cpp
ios::sync_with_stdio(false);
\`\`\`

- 不要再混用 scanf
- 同一份代码只能二选一
`;

describe('parseTipMarkdown', () => {
	it('一级标题作标题，元信息之后全部内容作正文', () => {
		const tip = parseTipMarkdown(TIP_DOC, 'docs/kb/tips/fast-io.md');

		expect(tip).toStrictEqual({
			id: 'tip-fast-io',
			title: '关同步放宽输入',
			body: [
				'在 main 开头关同步。',
				'',
				'```cpp',
				'ios::sync_with_stdio(false);',
				'```',
				'',
				'- 不要再混用 scanf',
				'- 同一份代码只能二选一',
			].join('\n'),
			tags: ['C++', '常数优化'],
		});
	});

	it('容忍 CRLF、BOM、多余空行与正文中的二级标题', () => {
		const markdown = '\uFEFF# 技巧\r\n\r\n- id: tip-a\r\n- tag：调试、边界\r\n\r\n正文第一段。\r\n\r\n## 补充\r\n\r\n正文第二段。\r\n';

		const tip = parseTipMarkdown(markdown, 'docs/kb/tips/a.md');

		expect(tip.id).toBe('tip-a');
		expect(tip.tags).toStrictEqual(['调试', '边界']);
		expect(tip.body).toContain('正文第一段。');
		expect(tip.body).toContain('## 补充');
		expect(tip.body).toContain('正文第二段。');
	});

	const invalidCases: { label: string; markdown: string; pattern: RegExp }[] = [
		{
			label: '空文档',
			markdown: '  \n\n',
			pattern: /技巧文档 .*文档是空的/,
		},
		{
			label: '缺少一级标题',
			markdown: '- id: tip-a\n',
			pattern: /必须以一级标题/,
		},
		{
			label: '未知元信息字段',
			markdown: '# 技巧\n\n- 作者: 某人\n\n正文\n',
			pattern: /未知元信息字段「作者」，可用字段：id、tag/,
		},
		{
			label: '缺 id',
			markdown: '# 技巧\n\n- tag: 调试\n\n正文\n',
			pattern: /技巧文档 docs\/kb\/tips\/x\.md 缺少元信息「- id: \.\.\.」/,
		},
		{
			label: '缺标签',
			markdown: '# 技巧\n\n- id: tip-a\n\n正文\n',
			pattern: /缺少元信息「- tag: \.\.\.」/,
		},
		{
			label: '标签为空',
			markdown: '# 技巧\n\n- id: tip-a\n- tag: 、\n\n正文\n',
			pattern: /元信息「tag」至少需要一个标签/,
		},
		{
			label: '正文为空',
			markdown: '# 技巧\n\n- id: tip-a\n- tag: 调试\n',
			pattern: /技巧正文不能为空/,
		},
	];

	for (const { label, markdown, pattern } of invalidCases) {
		it(`非法技巧文档直接报错：${label}`, () => {
			expect(() => parseTipMarkdown(markdown, 'docs/kb/tips/x.md')).toThrow(pattern);
		});
	}
});

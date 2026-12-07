import { describe, expect, it } from 'vitest';
import { computeStats } from '../domain/stats';
import { summarizePack, type KnowledgeBase } from '../domain/kb';
import type { Submission } from '../domain/submission';
import type { AnalysisResult } from '../domain/analysis';
import type { UserProfile } from '../domain/profile';
import { knowledgeBase } from '../kb';
import {
	PROMPT_VERSION,
	buildAnalysisMessages,
	resolveExpandedProblemCap,
} from './prompt';

const submissions: Submission[] = [
	{
		platform: 'Luogu',
		submitId: 1,
		submitTime: new Date('2025-11-12T12:00:00.000Z'),
		submitStatus: 'WA',
		submitScore: 30,
		submitContest: null,
		problem: {
			platform: 'Luogu',
			id: 'P1001',
			name: 'A+B Problem',
			difficulty: 1,
		},
	},
	{
		platform: 'Luogu',
		submitId: 2,
		submitTime: new Date('2025-11-13T12:00:00.000Z'),
		submitStatus: 'AC',
		submitScore: 100,
		submitContest: null,
		problem: {
			platform: 'Luogu',
			id: 'P1002',
			name: '过河卒',
			difficulty: 2,
		},
	},
];

const stats = computeStats(submissions);

const previousResult: AnalysisResult = {
	summary: '上一轮总结',
	suggestions: [
		{
			category: 'other',
			title: '上一轮建议',
			relatedProblems: [],
			basis: '上一轮依据',
		},
	],
};

const profile: UserProfile = {
	displayName: '猫娘',
	goal: '两个月内稳定通过 Div.2 C',
	notes: '每晚只有一小时，周末可以多练',
	updatedAt: new Date('2025-11-30T00:00:00.000Z'),
};

const emptyKb: KnowledgeBase = { tips: [], packs: [] };

/** 取出 user content 中以 `start` 开头、到 `end` 之前的内容 */
function sliceSection(content: string, start: string, end: string): string {
	const startIndex = content.indexOf(start);
	const endIndex = content.indexOf(end, startIndex + start.length);

	expect(startIndex).toBeGreaterThanOrEqual(0);
	expect(endIndex).toBeGreaterThan(startIndex);

	return content.slice(startIndex, endIndex);
}

/** 默认夹具下的题单小节 */
function packSectionOf(): string {
	const messages = buildAnalysisMessages({
		submissions,
		stats,
		profile: null,
		kb: knowledgeBase,
	});

	return sliceSection(messages[1].content, '### 题单数据包', '## 统计数据');
}

/** 从「已按你的 AC 难度分布展开 N 个题单」那一行读出被展开的题单 id */
function expandedPackIds(packSection: string): string[] {
	const line = packSection.split('\n').find((item) => item.includes('个题单的题目清单'));

	return line === undefined ? [] : [...line.matchAll(/pack-[a-z0-9-]+/g)].map((match) => match[0]);
}

describe('buildAnalysisMessages', () => {
	it('组装 system 与 user 消息，并包含全量提交和统计', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		});

		expect(messages.map(({ role }) => role)).toStrictEqual([
			'system',
			'user',
		]);
		expect(messages[0].content).toContain('JSON');
		expect(messages[1].content).toContain('P1001');
		expect(messages[1].content).toContain('P1002');
		expect(messages[1].content).toContain('"total": 2');
		expect(messages[1].content).toContain('"accepted": 1');
		expect(messages[1].content).toContain('"byVerdict"');
	});

	it('有上一轮结果时将其作为 assistant 消息', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
			previousResult,
		});

		expect(messages.map(({ role }) => role)).toStrictEqual([
			'system',
			'assistant',
			'user',
		]);
		expect(JSON.parse(messages[1].content)).toStrictEqual(previousResult);
		expect(messages[2].content).toContain('followUp');
	});

	it('上一轮结果为 null 时不添加 assistant 消息', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
			previousResult: null,
		});

		expect(messages.map(({ role }) => role)).toStrictEqual([
			'system',
			'user',
		]);
	});

	it('有画像时在统计数据之前注入用户画像小节', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile,
			kb: knowledgeBase,
		});
		const userContent = messages[1].content;

		expect(userContent).toContain('## 用户画像');
		expect(userContent).toContain(profile.displayName);
		expect(userContent).toContain(profile.goal);
		expect(userContent).toContain(profile.notes);
		expect(userContent.indexOf('## 用户画像')).toBeLessThan(
			userContent.indexOf('## 统计数据'),
		);
		expect(userContent).not.toContain('本次未提供用户画像');
		// 规则区必须告知模型如何称呼用户
		expect(messages[0].content).toContain('displayName');
	});

	it('画像为 null 时省略小节并声明本次未提供画像', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		});
		const userContent = messages[1].content;

		expect(userContent).not.toContain('## 用户画像');
		expect(userContent).toContain('本次未提供用户画像');
		expect(userContent).toContain('## 统计数据');
	});

	it('画像字段为空串时以占位符呈现，不伪造称呼', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			kb: knowledgeBase,
			profile: {
				displayName: '   ',
				goal: '',
				notes: '',
				updatedAt: new Date('2025-12-01T00:00:00.000Z'),
			},
		});

		expect(messages[1].content).toContain('## 用户画像');
		expect(messages[1].content).toContain('（未填写）');
	});

	it('PROMPT_VERSION 已随题单注入策略调整升到 4', () => {
		expect(PROMPT_VERSION).toBe(4);
	});
});

describe('教练知识库注入', () => {
	it('在画像小节之后、统计数据之前注入知识库小节', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile,
			kb: knowledgeBase,
		});
		const userContent = messages[1].content;
		const kbIndex = userContent.indexOf('## 教练知识库');

		expect(kbIndex).toBeGreaterThan(userContent.indexOf('## 用户画像'));
		expect(kbIndex).toBeLessThan(userContent.indexOf('## 统计数据'));
		expect(userContent).toContain(`### 技巧（${knowledgeBase.tips.length} 条）`);
		expect(userContent).toContain(`### 题单数据包（${knowledgeBase.packs.length} 个）`);
	});

	it('技巧条目全量注入：id、标题、正文与标签都在', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		});
		const userContent = messages[1].content;

		for (const tip of knowledgeBase.tips) {
			expect(userContent).toContain(`[${tip.id}]`);
			expect(userContent).toContain(tip.title);
			expect(userContent).toContain(tip.tags.join('、'));

			// 正文按行缩进注入，逐行断言：markdown 正文的段落、列表、代码块都要完整进 prompt
			for (const line of tip.body.split('\n')) {
				const trimmed = line.trim();

				if (trimmed !== '') {
					expect(userContent).toContain(trimmed);
				}
			}
		}
	});

	it('题单包注入标题、题数、说明与派生摘要', () => {
		const packSection = packSectionOf();

		for (const pack of knowledgeBase.packs) {
			const summary = summarizePack(pack);

			expect(packSection).toContain(`[${pack.id}] ${pack.name}（${pack.problems.length} 题）`);
			expect(packSection).toContain(pack.description);

			if (summary.difficulty !== null) {
				expect(packSection).toContain(
					`中位 ${summary.difficulty.median}，四分位 ${summary.difficulty.p25}–${summary.difficulty.p75}`,
				);
			}

			for (const topic of summary.topics) {
				expect(packSection).toContain(`${topic.name} ${topic.count}`);
			}
		}
	});

	it('题单按难度带展开：最多 3 个，其余只留摘要', () => {
		const packSection = packSectionOf();
		const expandedIds = expandedPackIds(packSection);

		expect(expandedIds.length).toBeGreaterThan(0);
		expect(expandedIds.length).toBeLessThanOrEqual(3);

		const expandedPacks = knowledgeBase.packs.filter((pack) => expandedIds.includes(pack.id));
		const expandedProblems = expandedPacks.flatMap((pack) => pack.problems);

		// 展开的题单必须落在用户 AC 难度中位（夹具里唯一 AC 的是 P1002，难度 2）的 ±1 内
		for (const pack of expandedPacks) {
			const difficulty = summarizePack(pack).difficulty;

			expect(difficulty).not.toBeNull();
			expect(Math.abs((difficulty?.median ?? 0) - 2)).toBeLessThanOrEqual(1);
		}

		const problemLines = packSection.split('\n').filter((line) => /^\s+- \S+\/\S+ · /.test(line));

		expect(problemLines).toHaveLength(expandedProblems.length);

		// 未展开题单的题号不得出现；同一道题若已在展开包里出现，则不重复断言
		const expandedKeys = new Set(expandedProblems.map((problem) => `${problem.platform}/${problem.id}`));

		for (const pack of knowledgeBase.packs) {
			if (expandedIds.includes(pack.id)) {
				continue;
			}

			for (const problem of pack.problems) {
				if (expandedKeys.has(`${problem.platform}/${problem.id}`)) {
					continue;
				}

				expect(packSection).not.toContain(`- ${problem.platform}/${problem.id} · `);
			}
		}
	});

	it('展开的题单逐题行只注入平台/题号与知识点，题目名与难度不出现', () => {
		const packSection = packSectionOf();
		const expandedIds = expandedPackIds(packSection);
		const lines = new Set(packSection.split('\n').map((line) => line.trim()));

		for (const pack of knowledgeBase.packs) {
			if (!expandedIds.includes(pack.id)) {
				continue;
			}

			for (const problem of pack.problems) {
				const topics = problem.topics.length === 0 ? '未标注' : problem.topics.join('、');

				// 题目名可能恰好等于某个知识点，因此按逐题行整行匹配，而不是全文子串匹配
				expect(lines.has(`- ${problem.platform}/${problem.id} · ${topics}`)).toBe(true);
			}
		}

		expect(packSection).not.toContain('difficulty');
	});

	it('题单小节不随题单总量线性膨胀', () => {
		// 全量注入 696 道题约 34.8k 字符；摘要 + 3 个包展开应显著更小
		expect(packSectionOf().length).toBeLessThan(9000);
	});

	it('空知识库仍保留小节并给出占位说明', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: emptyKb,
		});
		const userContent = messages[1].content;

		expect(userContent).toContain('## 教练知识库');
		expect(userContent).toContain('知识库暂未收录技巧条目');
		expect(userContent).toContain('知识库暂未收录题单');
	});

	it('SYSTEM_PROMPT 要求优先利用知识库且禁止编造条目', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		});
		const system = messages[0].content;

		expect(system).toContain('教练知识库');
		expect(system).toContain('优先利用');
		expect(system).toContain('禁止编造知识库');
	});
});

describe('注入预算对题单展开的约束', () => {
	it('未设置预算时按常量上限展开，行为与 v4 一致', () => {
		expect(resolveExpandedProblemCap()).toBe(400);
		expect(resolveExpandedProblemCap(Number.NaN)).toBe(400);
		expect(resolveExpandedProblemCap(0)).toBe(400);
		expect(resolveExpandedProblemCap(-1)).toBe(400);
	});

	it('预算越小可展开的题目越少', () => {
		const generous = resolveExpandedProblemCap(400_000);
		const tight = resolveExpandedProblemCap(10_000);

		expect(generous).toBe(400);
		expect(tight).toBeLessThan(generous);
		expect(tight).toBeGreaterThan(0);
	});

	it('极小预算下不展开任何题目', () => {
		expect(resolveExpandedProblemCap(1)).toBe(0);
	});

	it('预算收紧后 prompt 里的展开题单变少', () => {
		const build = (contextBudget?: number) => buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
			contextBudget,
		})[1].content;

		const full = build();
		const tight = build(1);

		const countLines = (text: string) => (text.match(/^ {4}- /gm) ?? []).length;

		expect(countLines(full)).toBeGreaterThan(0);
		expect(countLines(tight)).toBe(0);
	});
});

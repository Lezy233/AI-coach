import { describe, expect, it } from 'vitest';
import { computeStats } from '../domain/stats';
import { summarizePack, type KnowledgeBase } from '../domain/kb';
import { EMPTY_SUBMISSION_METRICS, type Submission } from '../domain/submission';
import type { AnalysisResult } from '../domain/analysis';
import type { UserProfile } from '../domain/profile';
import { knowledgeBase } from '../kb';
import {
	PROMPT_VERSION,
	buildAnalysisMessages as buildAnalysisAssembly,
	type BuildAnalysisMessagesInput,
} from './prompt';
import type { ChatMessage } from './client';
import { resolveExpandedProblemCap } from './kb-retrieve';

/** 组装结果同时给出候选集，本文件绝大多数用例只关心消息本身 */
function buildAnalysisMessages(input: BuildAnalysisMessagesInput): ChatMessage[] {
	return buildAnalysisAssembly(input).messages;
}

const submissions: Submission[] = [
	{
		platform: 'Luogu',
		submitId: 1,
		submitTime: new Date('2025-11-12T12:00:00.000Z'),
		submitStatus: 'WA',
		submitScore: 30,
		submitContest: null,
		metrics: EMPTY_SUBMISSION_METRICS,
		problem: {
			platform: 'Luogu',
			id: 'P1001',
			name: 'A+B Problem',
			difficulty: 1,
			tags: [],
		},
	},
	{
		platform: 'Luogu',
		submitId: 2,
		submitTime: new Date('2025-11-13T12:00:00.000Z'),
		submitStatus: 'AC',
		submitScore: 100,
		submitContest: null,
		metrics: EMPTY_SUBMISSION_METRICS,
		problem: {
			platform: 'Luogu',
			id: 'P1002',
			name: '过河卒',
			difficulty: 2,
			tags: [],
		},
	},
];

const stats = computeStats(submissions);

/** 造一条提交记录：只关心题号与时间，其余字段与上面的夹具保持一致 */
function makeSubmission(overrides: Partial<Submission>): Submission {
	return {
		platform: 'Luogu',
		submitId: 1,
		submitTime: new Date('2025-11-12T12:00:00.000Z'),
		submitStatus: 'AC',
		submitScore: 100,
		submitContest: null,
		metrics: EMPTY_SUBMISSION_METRICS,
		problem: {
			platform: 'Luogu',
			id: 'P1001',
			name: 'A+B Problem',
			difficulty: 1,
			tags: [],
		},
		...overrides,
	};
}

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
	level: 'competitive',
	goal: 'xcpc',
	focus: '队伍里负责图论与数据结构',
	shortTermGoal: '两周内过完线段树专题',
	longTermGoal: 'Codeforces 橙名',
	weeklyProblems: 40,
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
		expect(userContent).toContain(profile.focus);
		expect(userContent).toContain(profile.shortTermGoal);
		expect(userContent).toContain(profile.longTermGoal);
		expect(userContent).toContain(profile.notes);
		// 结构化字段渲染成自然语言句子，而不是丢一段 JSON
		expect(userContent).toContain('有算法竞赛经验');
		expect(userContent).toContain('约 40 道');
		expect(userContent.indexOf('## 用户画像')).toBeLessThan(
			userContent.indexOf('## 统计数据'),
		);
		expect(userContent).not.toContain('本次未提供用户画像');
		// 规则区必须告知模型如何称呼用户
		expect(messages[0].content).toContain('displayName');
	});

	it('未填写每周题量时用占位符，不能被读成 0 道', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			kb: knowledgeBase,
			profile: { ...profile, weeklyProblems: null },
		});

		expect(messages[1].content).toContain('每周可投入题量：（未填写）');
		expect(messages[1].content).not.toContain('约 0 道');
	});

	it('规则区把每周题量声明为推荐量上限', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile,
			kb: knowledgeBase,
		});

		expect(messages[0].content).toContain('每周可投入题量');
		expect(messages[0].content).toContain('上限');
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
				level: 'unspecified',
				goal: 'unspecified',
				focus: '',
				shortTermGoal: '',
				longTermGoal: '',
				weeklyProblems: null,
				notes: '',
				updatedAt: new Date('2025-12-01T00:00:00.000Z'),
			},
		});

		expect(messages[1].content).toContain('## 用户画像');
		expect(messages[1].content).toContain('（未填写）');
	});

	it('PROMPT_VERSION 已随提交记录按预算裁剪升到 10', () => {
		expect(PROMPT_VERSION).toBe(10);
	});

	it('规则明确禁止把元数据层的代码习惯当成源码层结论', () => {
		const system = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		})[0].content;

		expect(system).toContain('codeHabit');
		expect(system).toContain('不包含任何源码');
		expect(system).toContain('不能');
		expect(system).toContain('压行');
		expect(system).toContain('字节');
		expect(system).toContain('platformsWithoutMetrics');
	});

	it('统计数据小节带上 codeHabit 维度', () => {
		const content = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		})[1].content;

		expect(content).toContain('"codeHabit"');
	});
});

describe('训练目标与平台策略', () => {
	it('XCPC 目标要求拓宽平台并多打比赛', () => {
		const userContent = buildAnalysisMessages({
			submissions,
			stats,
			profile,
			kb: knowledgeBase,
		})[1].content;

		expect(userContent).toContain('## 训练目标与平台策略');
		expect(userContent).toContain('XCPC / ICPC');
		expect(userContent).toContain('Codeforces、AtCoder 与牛客竞赛');
		expect(userContent).toContain('VP');
		// 平台覆盖取自本机提交记录，模型才能判断「拓宽平台」是不是空话
		expect(userContent).toContain('用户当前有提交记录的平台：Luogu');
	});

	it('蓝桥杯目标不把换平台与打比赛当成建议', () => {
		const userContent = buildAnalysisMessages({
			submissions,
			stats,
			profile: { ...profile, goal: 'lanqiao' },
			kb: knowledgeBase,
		})[1].content;

		expect(userContent).toContain('以洛谷单平台的专题题单为主即可');
		expect(userContent).toContain('不要把「换平台」本身写成一条建议');
		expect(userContent).not.toContain('必须定期打比赛');
	});

	it('未填写目标时按通用口吻，不假设需要拓宽平台', () => {
		const userContent = buildAnalysisMessages({
			submissions,
			stats,
			profile: { ...profile, goal: 'unspecified' },
			kb: knowledgeBase,
		})[1].content;

		expect(userContent).toContain('不要假设用户需要拓宽平台或打比赛');
	});

	it('画像为 null 时目标小节仍然存在，标注未说明', () => {
		const userContent = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		})[1].content;

		expect(userContent).toContain('## 训练目标与平台策略');
		expect(userContent).toContain('训练目标：未说明');
	});

	it('规则区声明比赛统计的盲区，避免把未知当成没打比赛', () => {
		const system = buildAnalysisMessages({
			submissions,
			stats,
			profile,
			kb: knowledgeBase,
		})[0].content;

		expect(system).toContain('undeterminedPlatforms');
		expect(system).toContain('不要因为它们没有比赛记录就断言用户没打比赛');
	});
});

describe('已给建议台账', () => {
	it('第一次体检显式声明没有提过任何建议', () => {
		const userContent = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		})[1].content;

		expect(userContent).toContain('## 已给过的建议');
		expect(userContent).toContain('这是第一次体检');
	});

	it('注入台账条目：类目、标题、首次与最近日期、重复次数与跟进状态', () => {
		const userContent = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
			adviceLedger: [
				{
					title: '补线段树懒标记',
					category: '巩固旧知识点',
					firstGivenDate: '2025-11-01',
					lastGivenDate: '2025-11-20',
					timesGiven: 3,
					lastStatus: 'in-progress',
				},
			],
		})[1].content;

		expect(userContent).toContain('[巩固旧知识点] 补线段树懒标记');
		expect(userContent).toContain('首次 2025-11-01');
		expect(userContent).toContain('最近 2025-11-20');
		expect(userContent).toContain('已重复 3 次');
		expect(userContent).toContain('上次跟进：进行中');
	});

	it('规则区要求默认不重复提出已给过的建议', () => {
		const system = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		})[0].content;

		expect(system).toContain('默认不再重复提出');
		expect(system).toContain('提过一次就够了');
	});

	it('台账小节排在提交记录之后，靠近生成位置', () => {
		const userContent = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
			adviceLedger: [],
		})[1].content;

		expect(userContent.indexOf('## 已给过的建议')).toBeGreaterThan(
			userContent.indexOf('## 全量提交记录'),
		);
	});
});

describe('重做旧题类目已移除', () => {
	it('规则区不再出现该类目，并明确不要重做已 AC 的题', () => {
		const system = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		})[0].content;

		expect(system).not.toContain('重做旧题');
		expect(system).toContain('不要建议用户重做已经 AC 的旧题');
	});
});

describe('题目白名单与候选集', () => {
	it('候选集覆盖展开的知识库题单与提交记录里的题目', () => {
		const { candidates } = buildAnalysisAssembly({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		});

		// 提交记录里的两道题一定在候选内，来源标记为 submission
		expect(candidates.get('Luogu/P1001')).toStrictEqual({
			problem: submissions[0].problem,
			source: 'submission',
			sourceKind: 'submission',
		});
		expect(candidates.get('Luogu/P1002')?.source).toBe('submission');

		// 展开的题单题目也在候选内，且带题单 id
		const expanded = knowledgeBase.packs.filter((pack) =>
			[...candidates.values()].some(
				(candidate) => candidate.sourceKind === 'kb-pack' && candidate.source === pack.id,
			),
		);

		expect(expanded.length).toBeGreaterThan(0);

		for (const pack of expanded) {
			for (const problem of pack.problems) {
				expect(candidates.get(`${problem.platform}/${problem.id}`)?.source).toBe(pack.id);
			}
		}
	});

	it('同一道题既在展开题单又在提交记录里时，以知识库为来源', () => {
		const expandedIds = [...buildAnalysisAssembly({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		}).candidates.values()]
			.filter((candidate) => candidate.sourceKind === 'kb-pack')
			.map((candidate) => candidate.source);
		const pack = knowledgeBase.packs.find((item) => expandedIds.includes(item.id));
		const problem = pack?.problems[0];

		expect(problem).toBeDefined();

		const withSameProblem: Submission[] = [
			...submissions,
			{
				...submissions[0],
				submitId: 99,
				problem: {
					platform: problem!.platform,
					id: problem!.id,
					name: problem!.name,
					difficulty: problem!.difficulty,
					tags: [],
				},
			},
		];
		const { candidates } = buildAnalysisAssembly({
			submissions: withSameProblem,
			stats: computeStats(withSameProblem),
			profile: null,
			kb: knowledgeBase,
		});

		expect(candidates.get(`${problem!.platform}/${problem!.id}`)?.sourceKind).toBe('kb-pack');
	});

	it('预算只够装固定成本时，题单不展开、提交记录也不注入，候选集为空', () => {
		const { candidates, budget } = buildAnalysisAssembly({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
			contextBudget: 1,
		});

		expect(candidates.size).toBe(0);
		expect(budget.injectedSubmissions).toBe(0);
		expect(budget.totalSubmissions).toBe(submissions.length);
	});

	it('候选集与注入同源：裁剪后没注入的提交题目不可引用', () => {
		// 40 条记录约 3.3k token；用空知识库把固定成本压到最小，预算就能稳定落在中间
		const many = Array.from({ length: 40 }, (_, index) => makeSubmission({
			submitId: 100 + index,
			submitTime: new Date(Date.UTC(2025, 10, 1 + index)),
			problem: {
				platform: 'Luogu',
				id: `P${String(2000 + index)}`,
				name: `题 ${String(index)}`,
				difficulty: 2,
				tags: [],
			},
		}));
		const stats40 = computeStats(many);
		const { candidates, budget } = buildAnalysisAssembly({
			submissions: many,
			stats: stats40,
			profile: null,
			kb: { tips: [], packs: [] },
			contextBudget: 2_500,
		});

		expect(budget.injectedSubmissions).toBeGreaterThan(0);
		expect(budget.injectedSubmissions).toBeLessThan(many.length);

		// 注入的是最近 N 条，候选集必须恰好是这些题目
		const expected = many
			.slice()
			.sort((left, right) => right.submitTime.getTime() - left.submitTime.getTime())
			.slice(0, budget.injectedSubmissions)
			.map((item) => `${item.problem.platform}/${item.problem.id}`);

		expect([...candidates.keys()].sort()).toStrictEqual(expected.sort());
	});

	it('规则区要求题号来自输入，并声明题目名与难度由本地回填', () => {
		const system = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		})[0].content;

		expect(system).toContain('禁止编造题号');
		expect(system).toContain('题目名与逐题难度由本地回填');
		expect(system).not.toContain('masteryProfile');
	});
});

describe('提交记录脱敏', () => {
	/** 取出 user content 里「最近提交记录」小节的 JSON 正文并解析 */
	function submissionRecordsOf(messages: ReturnType<typeof buildAnalysisMessages>) {
		const content = messages[messages.length - 1].content;
		const section = sliceSection(content, '## 最近提交记录', '请只输出符合要求的 JSON。');
		const start = section.indexOf('```json') + '```json'.length;
		const end = section.lastIndexOf('```');

		return JSON.parse(section.slice(start, end)) as Record<string, unknown>[];
	}

	function build(submissionsToUse: Submission[] = submissions) {
		return buildAnalysisMessages({
			submissions: submissionsToUse,
			stats: computeStats(submissionsToUse),
			profile: null,
			kb: knowledgeBase,
		});
	}

	it('不出现 submitId 字段', () => {
		const userContent = build()[1].content;

		expect(userContent).not.toContain('submitId');
	});

	it('每条提交带一个 pseudonym，其余字段保留', () => {
		const records = submissionRecordsOf(build());

		expect(records).toHaveLength(submissions.length);

		for (const record of records) {
			expect(record.pseudonym).toMatch(/^S[0-9a-f]{12}$/);
			expect(record).not.toHaveProperty('submitId');
		}

		// 注入顺序是「时间从近到远」，与传入顺序无关
		expect(records.map((record) => record.submitStatus)).toStrictEqual(['AC', 'WA']);
		expect(records.map((record) => record.submitScore)).toStrictEqual([100, 30]);
		expect(records.map((record) => record.submitTime)).toStrictEqual([
			'2025-11-13T12:00:00.000Z',
			'2025-11-12T12:00:00.000Z',
		]);
		expect(records.map((record) => record.problem)).toStrictEqual([
			{ platform: 'Luogu', id: 'P1002', name: '过河卒', difficulty: 2, tags: [] },
			{ platform: 'Luogu', id: 'P1001', name: 'A+B Problem', difficulty: 1, tags: [] },
		]);
	});

	it('小节内说明 pseudonym 的含义，且 system 规则禁止把它当真实编号', () => {
		const messages = build();

		expect(messages[1].content).toContain('pseudonym 是本地生成的伪 ID');
		expect(messages[0].content).toContain('pseudonym');
		expect(messages[0].content).toContain('不要猜测或编造真实编号');
	});

	it('同一批提交生成的 pseudonym 稳定，新增提交不影响旧伪 ID', () => {
		const before = submissionRecordsOf(build()).map((record) => record.pseudonym);
		const grown: Submission[] = [
			...submissions,
			{
				platform: 'Luogu',
				submitId: 0,
				submitTime: new Date('2025-11-11T12:00:00.000Z'),
				submitStatus: 'AC',
				submitScore: 100,
				submitContest: null,
				metrics: EMPTY_SUBMISSION_METRICS,
				problem: {
					platform: 'Luogu',
					id: 'P1000',
					name: '更早的题',
					difficulty: 1,
					tags: [],
				},
			},
		];
		const after = submissionRecordsOf(build(grown)).map((record) => record.pseudonym);

		expect(after).toHaveLength(3);

		for (const pseudonym of before) {
			expect(after).toContain(pseudonym);
		}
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
	it('未设置预算时按常量上限展开', () => {
		expect(resolveExpandedProblemCap()).toBe(400);
		expect(resolveExpandedProblemCap(Number.NaN)).toBe(400);
		expect(resolveExpandedProblemCap(-1)).toBe(400);
	});

	it('预算是「已切好的一块」：直接按单行 token 数换算，不再乘比例', () => {
		expect(resolveExpandedProblemCap(400_000)).toBe(400);
		// 1300 token ≈ 100 行题目清单
		expect(resolveExpandedProblemCap(1_300)).toBe(100);
		expect(resolveExpandedProblemCap(1_299)).toBe(99);
	});

	it('预算为 0 是合法值：一题都不展开', () => {
		expect(resolveExpandedProblemCap(0)).toBe(0);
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

describe('提交记录按预算裁剪', () => {
	const many = Array.from({ length: 40 }, (_, index) => makeSubmission({
		submitId: 100 + index,
		submitTime: new Date(Date.UTC(2025, 10, 1 + index)),
		problem: {
			platform: 'Luogu',
			id: `P${String(2000 + index)}`,
			name: `题 ${String(index)}`,
			difficulty: 2,
			tags: [],
		},
	}));
	const stats40 = computeStats(many);
	/** 空知识库把固定成本压到最小，预算就能稳定落在「装得下一部分」的区间 */
	const emptyKb = { tips: [], packs: [] };

	it('未设置预算时注入全部记录，标题写明条数', () => {
		const { messages, budget } = buildAnalysisAssembly({
			submissions: many,
			stats: stats40,
			profile: null,
			kb: emptyKb,
		});
		const content = messages[messages.length - 1].content;

		expect(budget.injectedSubmissions).toBe(40);
		expect(budget.totalSubmissions).toBe(40);
		expect(budget.budget).toBeNull();
		expect(content).toContain('## 最近提交记录（40 条 / 共 40 条）');
		// 全部注入时不必声明「更早的没注入」
		expect(content).not.toContain('更早的提交没有注入');
	});

	it('预算不足时只注入最近的一部分，并显式声明裁剪', () => {
		const { messages, budget } = buildAnalysisAssembly({
			submissions: many,
			stats: stats40,
			profile: null,
			kb: emptyKb,
			contextBudget: 2_500,
		});
		const content = messages[messages.length - 1].content;

		expect(budget.injectedSubmissions).toBeGreaterThan(0);
		expect(budget.injectedSubmissions).toBeLessThan(40);
		expect(content).toContain(`## 最近提交记录（${String(budget.injectedSubmissions)} 条 / 共 40 条）`);
		expect(content).toContain('更早的提交没有注入');
		// 注入的必须是最近的那几条
		expect(content).toContain('P2039');
		expect(content).not.toContain('P2000');
	});

	it('估算总量落在安全线以内，因此不会触发超预算拦截', () => {
		const { budget } = buildAnalysisAssembly({
			submissions: many,
			stats: stats40,
			profile: null,
			kb: emptyKb,
			contextBudget: 2_500,
		});

		expect(budget.estimatedTokens).toBeLessThanOrEqual(2_500 * 0.9);
		expect(budget.overBudget).toBe(false);
	});

	it('固定成本就吃光预算时如实标记超预算，而不是硬发出去', () => {
		const { messages, budget } = buildAnalysisAssembly({
			submissions: many,
			stats: stats40,
			profile: null,
			kb: emptyKb,
			contextBudget: 100,
		});
		const content = messages[messages.length - 1].content;

		expect(budget.injectedSubmissions).toBe(0);
		expect(budget.overBudget).toBe(true);
		expect(content).toContain('本次注入预算不足以容纳任何提交记录');
	});

	it('system 规则要求不要把没注入的记录当成不存在', () => {
		const system = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			kb: knowledgeBase,
		})[0].content;

		expect(system).toContain('不要把没注入的记录当成不存在');
	});
});

import { describe, expect, it } from 'vitest';
import type { AnalysisResult } from '../domain/analysis';
import type { KbPack, KbTip, KnowledgeBase } from '../domain/kb';
import type { ProblemList } from '../domain/problem-list';
import type { UserProfile } from '../domain/profile';
import { computeStats } from '../domain/stats';
import { EMPTY_SUBMISSION_METRICS, type Submission } from '../domain/submission';
import {
	CONSULT_HISTORY_TURNS,
	CONSULT_RECENT_SUBMISSIONS,
	buildConsultMessages,
	pickRecentSubmissions,
} from './consult-prompt';

function makePack(id: string, name: string, tags: string[], problems: KbPack['problems']): KbPack {
	return { id, name, description: '', tags, problems };
}

function packProblem(id: string, difficulty: number | null, topics: string[]): KbPack['problems'][number] {
	return { platform: 'Luogu', id, name: `题目 ${id}`, difficulty, tags: [], topics };
}

function tip(id: string, title: string, body: string, tags: string[]): KbTip {
	return { id, title, body, tags };
}

const kb: KnowledgeBase = {
	tips: [
		tip('tip-segment-tree', '线段树常见应用', '区间修改与懒标记。', ['线段树']),
		tip('tip-contest-reading', '比赛读题与时间分配', 'XCPC 赛制下先通读题目。', ['比赛']),
	],
	packs: [
		makePack('pack-segment-tree', '高级数据结构', ['线段树'], [
			packProblem('P3372', 5, ['线段树']),
			packProblem('P3373', 6, ['线段树', '区间修改']),
		]),
		makePack('pack-graph', '图论', ['最短路'], [packProblem('P4779', 4, ['最短路'])]),
	],
};

function makeSubmission(index: number): Submission {
	return {
		platform: 'Luogu',
		submitId: index,
		submitTime: new Date(Date.UTC(2025, 0, 1) + index * 3_600_000),
		submitStatus: 'AC',
		submitScore: 100,
		submitContest: null,
		metrics: EMPTY_SUBMISSION_METRICS,
		problem: {
			platform: 'Luogu',
			// 与本地题单夹具的题号（P1001 / P1002 / P3372）错开，避免互相干扰
			id: `P${2000 + index}`,
			name: `题目 ${index}`,
			difficulty: 3,
			tags: [],
		},
	};
}

const submissions: Submission[] = [1, 2, 3].map(makeSubmission);
const stats = computeStats(submissions);

const profile: UserProfile = {
	displayName: '猫娘',
	level: 'competitive',
	goal: 'xcpc',
	focus: '数据结构',
	shortTermGoal: '两周内把线段树应用到树上',
	longTermGoal: 'Codeforces 橙名',
	weeklyProblems: 40,
	notes: '每天晚上一小时',
	updatedAt: new Date('2025-11-30T00:00:00.000Z'),
};

const lists: ProblemList[] = [
	{
		id: 'list-local',
		name: '我的线段树题单',
		problems: [
			// 与知识库题单同名同号：候选来源应仍以知识库为准
			{ platform: 'Luogu', id: 'P3372', name: '线段树模板', difficulty: 5, tags: [] },
			{ platform: 'Luogu', id: 'P1002', name: '过河卒', difficulty: 2, tags: [] },
			{ platform: 'Luogu', id: 'P1001', name: 'A+B Problem', difficulty: 1, tags: [] },
		],
		createdAt: new Date('2025-11-01T00:00:00.000Z'),
		updatedAt: new Date('2025-11-20T00:00:00.000Z'),
	},
];

const latestAnalysis: AnalysisResult = {
	summary: '基础数据结构已经稳，可以上高级数据结构。',
	suggestions: [
		{
			category: '接触新知识点',
			title: '开始练线段树',
			relatedProblems: [],
			basis: 'AC 难度中位 4',
		},
	],
};

function userContentOf(messages: ReturnType<typeof buildConsultMessages>['messages']): string {
	const last = messages[messages.length - 1];

	expect(last.role).toBe('user');

	return last.content;
}

describe('buildConsultMessages', () => {
	it('空白问题直接抛错', () => {
		expect(() =>
			buildConsultMessages({
				query: '   ',
				submissions,
				stats,
				profile: null,
				kb,
			}),
		).toThrow('咨询问题不能为空');
	});

	it('问题小节在最前，末尾要求只回答该问题', () => {
		const { messages } = buildConsultMessages({
			query: '  线段树学完了，接下来做什么应用？  ',
			submissions,
			stats,
			profile,
			kb,
		});

		const content = userContentOf(messages);

		expect(content.startsWith('## 本次咨询的问题\n线段树学完了，接下来做什么应用？')).toBe(true);
		expect(content.trimEnd().endsWith('请只回答「本次咨询的问题」，并只输出符合要求的 JSON。')).toBe(true);
		// 画像小节复用体检的组装函数
		expect(content).toContain('## 用户画像');
		expect(content).toContain('猫娘');
	});

	it('按问题命中展开题单，并把展开的题目纳入候选', () => {
		const { messages, candidates, kbIds } = buildConsultMessages({
			query: '线段树应用',
			submissions,
			stats,
			profile: null,
			kb,
		});

		const content = userContentOf(messages);

		expect(content).toContain('已按你的问题命中展开 1 个题单的题目清单（pack-segment-tree）');
		expect(candidates.get('Luogu/P3372')).toStrictEqual({
			problem: { platform: 'Luogu', id: 'P3372', name: '题目 P3372', difficulty: 5, tags: [], topics: ['线段树'] },
			source: 'pack-segment-tree',
			sourceKind: 'kb-pack',
		});
		// 未命中的题单只有摘要，不进候选
		expect(candidates.has('Luogu/P4779')).toBe(false);
		// 知识库条目 id 全部可引用，无论是否展开
		expect([...kbIds.entries()].sort()).toStrictEqual([
			['pack-graph', 'pack'],
			['pack-segment-tree', 'pack'],
			['tip-contest-reading', 'tip'],
			['tip-segment-tree', 'tip'],
		]);
	});

	it('本地题单里未通过的题进入候选，已通过的题不进入', () => {
		const withSolved: Submission[] = [
			...submissions,
			{
				platform: 'Luogu',
				submitId: 99,
				submitTime: new Date('2025-12-01T00:00:00.000Z'),
				submitStatus: 'AC',
				submitScore: 100,
				submitContest: null,
				metrics: EMPTY_SUBMISSION_METRICS,
				problem: { platform: 'Luogu', id: 'P1001', name: 'A+B Problem', difficulty: 1, tags: [] },
			},
		];
		const { messages, candidates } = buildConsultMessages({
			// 问题里带上「线段树」，知识库题单才会被命中展开
			query: '线段树题单还剩什么',
			submissions: withSolved,
			stats: computeStats(withSolved),
			profile: null,
			kb,
			lists,
		});

		const content = userContentOf(messages);

		expect(content).toContain('## 本地题单进度');
		expect(content).toContain('- 我的线段树题单（已通过 1 / 共 3）');
		expect(content).toContain('未通过：Luogu/P3372、Luogu/P1002');
		expect(candidates.get('Luogu/P1002')?.sourceKind).toBe('list');
		expect(candidates.has('Luogu/P1001')).toBe(false);
		// 与知识库题单重复的题号仍以知识库为来源
		expect(candidates.get('Luogu/P3372')?.sourceKind).toBe('kb-pack');
	});

	it('没有本地题单时显式说明', () => {
		const { messages, candidates } = buildConsultMessages({
			query: '线段树应用',
			submissions,
			stats,
			profile: null,
			kb,
		});

		expect(userContentOf(messages)).toContain('（用户尚未创建本地题单）');
		expect(candidates.size).toBe(2);
	});

	it('只注入最近 N 条提交，且提交编号已脱敏', () => {
		const many = Array.from({ length: 100 }, (_, index) => makeSubmission(index + 1));
		const { messages } = buildConsultMessages({
			query: '最近在练什么',
			submissions: many,
			stats: computeStats(many),
			profile: null,
			kb,
		});

		const content = userContentOf(messages);

		expect(content).toContain(
			`## 最近提交记录（${CONSULT_RECENT_SUBMISSIONS} 条 / 共 100 条）`,
		);
		expect(content).not.toContain('submitId');
		expect(content).toContain('pseudonym');
		// 最早的记录没有注入，最新的记录在
		expect(content).not.toContain(makeSubmission(1).submitTime.toISOString());
		expect(content).toContain(makeSubmission(100).submitTime.toISOString());
	});

	it('没有提交记录时如实说明，不假装用户做过题', () => {
		const { messages } = buildConsultMessages({
			query: '线段树应用',
			submissions: [],
			stats: computeStats([]),
			profile: null,
			kb,
		});

		const content = userContentOf(messages);

		expect(content).toContain('## 最近提交记录（0 条 / 共 0 条）');
		expect(content).toContain('本机还没有提交记录');
	});

	it('多轮追问只注入最后几轮，且保持 user/assistant 交替', () => {
		const history = Array.from({ length: 5 }, (_, index) => ({
			question: `第 ${index + 1} 问`,
			result: {
				reply: `第 ${index + 1} 答`,
				problems: [
					{
						platform: 'Luogu' as const,
						id: 'P3372',
						name: '线段树模板',
						difficulty: 5,
						source: 'pack-segment-tree',
						reason: '',
					},
				],
				kbRefs: [],
				gaps: [],
			},
		}));

		const { messages } = buildConsultMessages({
			query: '那可持久化呢',
			submissions,
			stats,
			profile: null,
			kb,
			history,
		});

		expect(messages[0].role).toBe('system');
		expect(messages).toHaveLength(1 + CONSULT_HISTORY_TURNS * 2 + 1);
		expect(messages[1]).toStrictEqual({ role: 'user', content: '第 3 问' });
		expect(messages[2].content).toContain('第 3 答');
		// 历史里的推荐题号以文本形式保留，便于追问「上一轮那道题」
		expect(messages[2].content).toContain('Luogu/P3372');
		expect(messages[messages.length - 1].content).toContain('## 本次咨询的问题');
	});

	it('最近一次体检结论作为背景注入，缺省时整节省略', () => {
		const withAnalysis = userContentOf(
			buildConsultMessages({
				query: '线段树应用',
				submissions,
				stats,
				profile: null,
				kb,
				latestAnalysis,
			}).messages,
		);
		const without = userContentOf(
			buildConsultMessages({
				query: '线段树应用',
				submissions,
				stats,
				profile: null,
				kb,
			}).messages,
		);

		expect(withAnalysis).toContain('## 最近一次体检结论');
		expect(withAnalysis).toContain('基础数据结构已经稳');
		expect(withAnalysis).toContain('[接触新知识点] 开始练线段树');
		expect(without).not.toContain('## 最近一次体检结论');
	});

	it('注入摘要覆盖本次实际注入的规模', () => {
		const { inputSummary } = buildConsultMessages({
			query: '线段树应用',
			submissions,
			stats,
			profile: null,
			kb,
			lists,
		});

		// 知识库命中 P3372 / P3373，本地题单再补上 P1001 / P1002（P3372 重复只算一次）
		expect(inputSummary).toBe(
			'提交 3 / 共 3 条 · 命中题单 1 个 · 候选题目 4 道 · 本地题单 1 个 · 历史 0 轮',
		);
	});
});

describe('pickRecentSubmissions', () => {
	it('按提交时间倒序取前 N 条，同一时刻按平台与编号兜底', () => {
		const sameTime = [
			{ ...makeSubmission(2), platform: 'Luogu' as const },
			{ ...makeSubmission(1), platform: 'Luogu' as const },
			{ ...makeSubmission(3), platform: 'AtCoder' as const, submitTime: makeSubmission(2).submitTime },
		];

		// 2 与 3 同一时刻：平台名升序（AtCoder 在 Luogu 之前），同为 Luogu 时按编号升序
		expect(pickRecentSubmissions(sameTime, 3).map((item) => item.submitId)).toStrictEqual([3, 2, 1]);
		expect(pickRecentSubmissions(sameTime, 2).map((item) => item.submitId)).toStrictEqual([3, 2]);
		expect(pickRecentSubmissions(sameTime, 0)).toStrictEqual([]);
	});
});

describe('注入预算对咨询的约束', () => {
	it('未设置预算时注入条数仍受固定上限约束，且不判定超预算', () => {
		const submissions = Array.from({ length: 100 }, (_, index) => makeSubmission(index));
		const { budget, inputSummary } = buildConsultMessages({
			query: '线段树该做什么题',
			submissions,
			stats: computeStats(submissions),
			profile: null,
			kb,
		});

		expect(budget.injectedSubmissions).toBe(CONSULT_RECENT_SUBMISSIONS);
		expect(budget.totalSubmissions).toBe(100);
		expect(budget.budget).toBeNull();
		expect(budget.overBudget).toBe(false);
		expect(inputSummary).toContain(`提交 ${String(CONSULT_RECENT_SUBMISSIONS)} / 共 100 条`);
	});

	it('预算不足时在固定上限之下继续收紧', () => {
		const submissions = Array.from({ length: 100 }, (_, index) => makeSubmission(index));
		const { budget } = buildConsultMessages({
			query: '线段树该做什么题',
			submissions,
			stats: computeStats(submissions),
			profile: null,
			kb,
			contextBudget: 3_000,
		});

		expect(budget.injectedSubmissions).toBeGreaterThan(0);
		expect(budget.injectedSubmissions).toBeLessThan(CONSULT_RECENT_SUBMISSIONS);
		expect(budget.estimatedTokens).toBeLessThanOrEqual(3_000 * 0.9);
		expect(budget.overBudget).toBe(false);
	});

	it('固定成本就吃光预算时如实标记超预算', () => {
		const submissions = Array.from({ length: 10 }, (_, index) => makeSubmission(index));
		const { budget, messages } = buildConsultMessages({
			query: '线段树该做什么题',
			submissions,
			stats: computeStats(submissions),
			profile: null,
			kb,
			contextBudget: 100,
		});

		expect(budget.injectedSubmissions).toBe(0);
		expect(budget.overBudget).toBe(true);
		expect(messages[messages.length - 1].content).toContain('本次注入预算不足以容纳任何提交记录');
	});
});

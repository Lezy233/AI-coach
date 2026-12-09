import type { AnalysisResult } from '../domain/analysis';
import type { AdviceLedgerEntry } from '../domain/advice-ledger';
import type { ConsultCandidate, ConsultResult } from '../domain/consult';
import type { KnowledgeBase } from '../domain/kb';
import { computeListProgress, type ListProgress } from '../domain/list-progress';
import type { ProblemList } from '../domain/problem-list';
import type { UserProfile } from '../domain/profile';
import type { SubmissionStats } from '../domain/stats';
import type { Submission } from '../domain/submission';
import { redactSubmission, redactSubmissions } from './anonymize';
import {
	EXPANSION_BUDGET_RATIO,
	buildBudgetReport,
	estimateTokens,
	pickWithinBudget,
	resolveVariableBudget,
	type BudgetReport,
} from './budget';
import type { ChatMessage } from './client';
import { retrieveKb, type KbRetrieval } from './kb-retrieve';
import {
	buildAdviceLedgerSection,
	buildGoalSection,
	buildKnowledgeBaseSection,
	buildProfileSection,
	buildStatsSection,
} from './prompt';
import { pickRecentSubmissions } from './submission-window';

export { pickRecentSubmissions };

/**
 * 咨询模式（用户随时提问）的 prompt 组装。
 *
 * 与体检共用 `prompt.ts` 的分节函数与 `retrieveKb` 检索层，区别在三处：
 * 1. **知识库按问题检索**：传入 `query` 后按命中展开题单，不受难度带限制；
 * 2. **提交记录只注入最近 N 条**：咨询是问题驱动的，「线段树该做什么题」这类问题
 *    几乎不需要三年前的提交，而全量注入既贵又扩大隐私暴露面（体检才需要全量）；
 * 3. **输出 schema 不同**：自由文本 `reply` + 可校验的题目/引用/缺口附件。
 *
 * 组装结果同时给出 `candidates` 与 `kbIds`——解析层的白名单必须与本次注入**同源**，
 * 所以这两个集合与 `messages` 由同一次调用产出，调用方不得各自重算。
 */

export const CONSULT_PROMPT_VERSION = 5;

/**
 * 咨询注入的最近提交条数**上限**。
 *
 * 按用户自述的量级（每天最多 10 题、其中有效五六道）取 60 条，约覆盖一到两周，
 * 足够回答「最近在练什么」；更早的趋势由「统计数据」小节承担。
 * 注入预算不足时会在这个上限之下继续收紧（见 `budget.ts`）。
 */
export const CONSULT_RECENT_SUBMISSIONS = 60;

/** 多轮追问时注入的最近轮数；更早的轮次不注入，避免上下文被历史对话挤占 */
export const CONSULT_HISTORY_TURNS = 3;

/** 单个本地题单最多列出多少道未通过的题，超出只给总数 */
export const CONSULT_UNSOLVED_LIMIT = 20;

export type ConsultHistoryTurn = {
	question: string;
	result: ConsultResult;
};

export type BuildConsultMessagesInput = {
	/** 用户问题；空白串直接抛错——没有问题的咨询没有意义 */
	query: string;
	submissions: readonly Submission[];
	stats: SubmissionStats;
	profile: UserProfile | null;
	kb: KnowledgeBase;
	/** 用户自选题单；用于注入完成进度并把未通过的题纳入候选 */
	lists?: readonly ProblemList[];
	/** 同一会话里已有的问答，按时间升序；只取最后 `CONSULT_HISTORY_TURNS` 轮 */
	history?: readonly ConsultHistoryTurn[];
	/** 最近一次体检结果，作为长期记忆的背景注入 */
	latestAnalysis?: AnalysisResult | null;
	/** 已给建议台账：避免在回答里把体检已经提过的建议再端一遍 */
	adviceLedger?: readonly AdviceLedgerEntry[];
	/**
	 * 注入预算（token），覆盖整个 user content 与历史轮次。
	 * 未设置时不裁剪（提交记录仍受 `CONSULT_RECENT_SUBMISSIONS` 上限约束）。
	 */
	contextBudget?: number;
};

export type ConsultAssembly = {
	messages: ChatMessage[];
	/** 本次允许模型推荐的题目：`Platform/id` → 候选 */
	candidates: Map<string, ConsultCandidate>;
	/** 本次允许引用的知识库条目：id → 类型 */
	kbIds: Map<string, 'tip' | 'pack'>;
	/** 注入摘要，落库与界面展示用 */
	inputSummary: string;
	/** 本次注入的预算核算结果；调用方据此在发请求前拦截超预算的情况 */
	budget: BudgetReport;
};

const SYSTEM_PROMPT = [
	'你是一位算法竞赛教练。用户会随时向你提出一个具体问题，你要直接回答这个问题，而不是做一次全面的训练体检。',
	'',
	'只输出一个 JSON 对象，不要输出 Markdown 代码块、说明文字或任何 JSON 之外的字符。',
	'',
	'输出结构（reply 必须是第一个键）：',
	'{',
	'  "reply": "给用户看的正文，可用简短段落、列表与行内代码；不要复述 JSON 结构",',
	'  "problems": [',
	'    { "platform": "Luogu", "id": "P1001", "reason": "这道题能练到什么" }',
	'  ],',
	'  "kbRefs": [',
	'    { "id": "pack-xxx", "note": "引用它做什么" }',
	'  ],',
	'  "gaps": [',
	'    { "topic": "知识库未覆盖的知识点", "reason": "为什么这个问题需要它" }',
	'  ]',
	'}',
	'',
	'规则：',
	'- reply 必须是第一个键且不能为空；它是用户唯一会完整读到的部分，把结论放在最前面。',
	'- problems 只能来自输入中「题目清单」与「本地题单进度」里出现过的「平台/题号」；禁止编造题号，也不要推荐输入里没有的题目。不确定时宁可少推荐几道。',
	'- problems 的 reason 说明这道题练什么；不要在 reply 里重复罗列题号，题目清单由界面单独渲染。',
	'- kbRefs 的 id 只能来自输入中出现的技巧与题单 id。',
	'- gaps 只写「知识库确实没有覆盖、但回答这个问题需要」的内容；已经覆盖的不要写，没有缺口时给空数组。',
	'- 题目名与逐题难度没有注入给你，禁止在 reply 里凭印象写出题目名或具体难度数值。',
	'- 难度口径：洛谷的 1–8 档位与 Codeforces 的 rating 不可换算，不要跨平台比较难度。',
	'- 引用提交记录时使用 pseudonym（本地生成的伪 ID），不要猜测或编造真实提交编号。',
	'- 如果提供了用户画像：称呼用户时使用 displayName（为空则用 "你"），并结合其中声明的水平定位、专攻方向、短期与长期目标以及补充说明。',
	'- 画像里的「每周可投入题量」是推荐量的上限：推荐的题目数量不要明显超出它，除非明确说明这是可选的加练。',
	'- 输入里的提交记录只有最近一部分：判断长期趋势请依据「统计数据」，不要把没注入的记录当成不存在。',
	'- 「训练目标与平台策略」决定平台广度与是否建议打比赛：目标是蓝桥杯这类省赛/校赛时，不要把「换平台」「去打比赛」当成建议；目标是 XCPC 时，缺参赛经历就要直说。',
	'- 「已给过的建议」里的条目默认不要在 reply 里重复；用户问的就是那条建议时除外。',
	'- 「统计数据」里的 contest 维度只覆盖能判定比赛与否的平台；undeterminedPlatforms 里的平台无法判断是否打过比赛，不要据此断言。',
	'- 「统计数据」里的 codeHabit 只来自提交列表的元数据（语言与源码字节数），**不含任何源码**：不要据此断言用户压行、命名随意或缺少注释。codeLength 的单位是字节，与题目难度强相关，跨题跨平台都不可比；platformsWithoutMetrics 表示没有数据，不表示用户只用一种语言。',
	'- 信息不足时，先在 reply 里说明缺什么、建议用户补充什么，不要靠编造填满。',
].join('\n');

/** 标题行是 `PromptInspectorPanel` 折叠逻辑的锚点，改动需同步 `prompt-preview.ts` */
function recentSubmissionsHeading(injected: number, total: number): string {
	return `## 最近提交记录（${injected} 条 / 共 ${total} 条）`;
}

export function buildRecentSubmissionsSection(
	submissions: readonly Submission[],
	total: number,
): string[] {
	if (submissions.length === 0) {
		return [
			recentSubmissionsHeading(0, total),
			total === 0
				? '本机还没有提交记录：本次咨询只能依据知识库、题单进度与用户描述作答，不要假设用户做过哪些题。'
				: '本次注入预算不足以容纳任何提交记录：只能依据知识库、题单进度与用户描述作答，不要假设用户做过哪些题。',
			'',
		];
	}

	return [
		recentSubmissionsHeading(submissions.length, total),
		'每条记录的 pseudonym 是本地生成的伪 ID，仅用于在本次咨询内指代同一条提交，不是平台上的真实提交编号。',
		'更早的提交没有注入：判断长期趋势请依据「统计数据」，不要把没注入的记录当成不存在。',
		'```json',
		JSON.stringify(redactSubmissions(submissions)),
		'```',
		'',
	];
}

type ListProgressEntry = { list: ProblemList; progress: ListProgress };

function collectListProgress(
	lists: readonly ProblemList[],
	submissions: readonly Submission[],
): ListProgressEntry[] {
	// computeListProgress 只读数组，但签名要求可变数组；复制一次避免把调用方的只读视图带进去
	const all = [...submissions];

	return lists.map((list) => ({ list, progress: computeListProgress(list, all) }));
}

/**
 * 本地题单进度小节，并把「未通过的题」并入候选集。
 *
 * 未通过的题是用户自己录入的真实题号，因此可以安全地作为推荐候选；
 * 已通过的题不进候选，避免模型把做过的题再推一遍。
 */
export function buildListProgressSection(
	entries: readonly ListProgressEntry[],
): { lines: string[]; candidates: Map<string, ConsultCandidate> } {
	const candidates = new Map<string, ConsultCandidate>();
	const lines = [
		'## 本地题单进度',
		'以下题单由用户自己维护。「未通过」是真实存在的题号，可以直接推荐；已通过的题不要重复推荐。',
		'',
	];

	if (entries.length === 0) {
		lines.push('（用户尚未创建本地题单）', '');
		return { lines, candidates };
	}

	for (const { list, progress } of entries) {
		lines.push(`- ${list.name}（已通过 ${progress.solved} / 共 ${progress.total}）`);

		const unsolved = progress.items.filter((item) => !item.accepted);

		if (unsolved.length === 0) {
			lines.push('  未通过：（无）');
			continue;
		}

		const shown = unsolved.slice(0, CONSULT_UNSOLVED_LIMIT);
		const keys = shown.map((item) => {
			const key = `${item.problem.platform}/${item.problem.id}`;

			if (!candidates.has(key)) {
				candidates.set(key, {
					problem: item.problem,
					source: list.id,
					sourceKind: 'list',
				});
			}

			return key;
		});

		const suffix = unsolved.length > shown.length
			? ` 等共 ${unsolved.length} 道`
			: '';

		lines.push(`  未通过：${keys.join('、')}${suffix}`);
	}

	lines.push('');

	return { lines, candidates };
}

function buildLatestAnalysisSection(result: AnalysisResult | null | undefined): string[] {
	if (result === null || result === undefined) {
		return [];
	}

	const lines = [
		'## 最近一次体检结论',
		'这是周期性分析给出的背景信息，用于了解用户当前整体进展；它不是本次问题的答案。',
		'',
		`总结：${result.summary}`,
	];

	if (result.suggestions.length > 0) {
		lines.push('建议：');

		for (const suggestion of result.suggestions) {
			lines.push(`- [${suggestion.category}] ${suggestion.title}`);
		}
	}

	lines.push('');

	return lines;
}

function buildQuestionSection(query: string): string[] {
	return ['## 本次咨询的问题', query, ''];
}

/** 历史轮次的 assistant 内容：只保留正文与推荐题号，避免把整份 JSON 塞回上下文 */
function historyAssistantContent(result: ConsultResult): string {
	if (result.problems.length === 0) {
		return result.reply;
	}

	const keys = result.problems.map((problem) => `${problem.platform}/${problem.id}`);

	return `${result.reply}\n\n（这一轮推荐的题目：${keys.join('、')}）`;
}

function collectKbCandidates(
	retrieval: KbRetrieval,
	target: Map<string, ConsultCandidate>,
): void {
	for (const plan of retrieval.plans) {
		if (!plan.expanded) {
			continue;
		}

		for (const problem of plan.pack.problems) {
			const key = `${problem.platform}/${problem.id}`;

			// 知识库题单优先：它带知识点标注，界面上也更好解释来源
			if (!target.has(key)) {
				target.set(key, {
					problem,
					source: plan.pack.id,
					sourceKind: 'kb-pack',
				});
			}
		}
	}
}

function collectKbIds(kb: KnowledgeBase): Map<string, 'tip' | 'pack'> {
	const ids = new Map<string, 'tip' | 'pack'>();

	for (const tip of kb.tips) {
		ids.set(tip.id, 'tip');
	}

	for (const pack of kb.packs) {
		ids.set(pack.id, 'pack');
	}

	return ids;
}

export function buildConsultMessages({
	query,
	submissions,
	stats,
	profile,
	kb,
	lists = [],
	history = [],
	latestAnalysis = null,
	adviceLedger = [],
	contextBudget,
}: BuildConsultMessagesInput): ConsultAssembly {
	const trimmed = query.trim();

	if (trimmed === '') {
		throw new Error('咨询问题不能为空');
	}

	const recentHistory = history.slice(-CONSULT_HISTORY_TURNS);
	const progressEntries = collectListProgress(lists, submissions);
	const listSection = buildListProgressSection(progressEntries);
	const candidates = new Map<string, ConsultCandidate>();

	// 固定成本：问题、画像、目标、统计、题单进度、最近体检、台账、收尾指令与历史轮次。
	// 它们都不可裁剪，先量出来扣掉，剩下的才轮到题单展开与提交记录。
	const fixedGroups = [
		buildQuestionSection(trimmed),
		buildProfileSection(profile),
		buildGoalSection(profile, [...new Set(submissions.map((item) => item.platform))].sort(
			(left, right) => (left < right ? -1 : left > right ? 1 : 0),
		)),
		buildStatsSection(stats),
		listSection.lines,
		buildLatestAnalysisSection(latestAnalysis),
		buildAdviceLedgerSection(adviceLedger),
		['请只回答「本次咨询的问题」，并只输出符合要求的 JSON。'],
	];
	const historyTokens = recentHistory.reduce(
		(sum, turn) => sum
			+ estimateTokens(turn.question)
			+ estimateTokens(historyAssistantContent(turn.result)),
		0,
	);
	const fixedTokens = estimateTokens(SYSTEM_PROMPT)
		+ historyTokens
		+ fixedGroups.reduce((sum, lines) => sum + estimateTokens(lines.join('\n')), 0);
	const variableBudget = resolveVariableBudget(contextBudget, fixedTokens);

	const retrieval = retrieveKb({
		kb,
		stats,
		query: trimmed,
		expansionBudget: variableBudget === null
			? undefined
			: variableBudget * EXPANSION_BUDGET_RATIO,
	});

	collectKbCandidates(retrieval, candidates);

	for (const [key, candidate] of listSection.candidates) {
		if (!candidates.has(key)) {
			candidates.set(key, candidate);
		}
	}

	const kbLines = buildKnowledgeBaseSection(retrieval);
	const recentBudget = variableBudget === null
		? null
		: Math.max(0, variableBudget - estimateTokens(kbLines.join('\n')));
	const recent = pickWithinBudget(
		pickRecentSubmissions(submissions, CONSULT_RECENT_SUBMISSIONS),
		recentBudget,
		(submission) => estimateTokens(JSON.stringify(redactSubmission(submission))) + 1,
	);

	const userContent = [
		...fixedGroups[0],
		...fixedGroups[1],
		...fixedGroups[2],
		...kbLines,
		...fixedGroups[3],
		...buildRecentSubmissionsSection(recent, submissions.length),
		...fixedGroups[4],
		...fixedGroups[5],
		...fixedGroups[6],
		...fixedGroups[7],
	].join('\n');

	const messages: ChatMessage[] = [{ role: 'system', content: SYSTEM_PROMPT }];

	for (const turn of recentHistory) {
		messages.push({ role: 'user', content: turn.question });
		messages.push({ role: 'assistant', content: historyAssistantContent(turn.result) });
	}

	messages.push({ role: 'user', content: userContent });

	const inputSummary = [
		`提交 ${recent.length} / 共 ${submissions.length} 条`,
		`命中题单 ${retrieval.expandedIds.length} 个`,
		`候选题目 ${candidates.size} 道`,
		`本地题单 ${lists.length} 个`,
		`历史 ${recentHistory.length} 轮`,
	].join(' · ');

	return {
		messages,
		candidates,
		kbIds: collectKbIds(kb),
		inputSummary,
		budget: buildBudgetReport({
			budget: contextBudget,
			messages,
			injectedSubmissions: recent.length,
			totalSubmissions: submissions.length,
		}),
	};
}

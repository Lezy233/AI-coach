import type { AnalysisCandidate, AnalysisResult } from '../domain/analysis';
import type { KbPackSummary, KnowledgeBase } from '../domain/kb';
import { problemKey } from '../domain/problem';
import { PROFILE_LEVEL_LABELS, type UserProfile } from '../domain/profile';
import type { SubmissionStats } from '../domain/stats';
import type { Submission } from '../domain/submission';
import { redactSubmissions } from './anonymize';
import type { ChatMessage } from './client';
import { retrieveKb, type KbPackPlan, type KbRetrieval } from './kb-retrieve';

/**
 * Prompt 版本号。
 *
 * 任何会影响模型输出的改动——修改 SYSTEM_PROMPT、
 * 调整各 build*Section 的字段或结构——都必须手动 +1。
 * 该版本号会进入分析指纹，用来让旧的分析结果失效并触发重新生成。
 *
 * 变更记录：
 * - v2：注入「用户画像」小节；
 * - v3：注入「教练知识库」小节（技巧全量 + 题单映射），并补充知识库使用规则；
 * - v4：题单不再全量注入题目清单，改为「摘要全量 + 按难度带展开 ≤3 个」
 *        （难度中位/四分位/分布 + 知识点构成），并新增用户侧 AC 难度分布；
 * - v5：提交记录脱敏（`submitId` → 本地伪 ID `pseudonym`），组装层拆成分节函数，
 *        知识库展开依据抽到 `retrieveKb`（没有问题时行为与 v4 完全一致）。
 * - v6：画像从三段自由文本改为结构化字段（水平定位 / 专攻方向 / 短期目标 /
 *        长期目标 / 每周题量），渲染成画像小节的不同句子。模板仍只有一份。
 * - v7：输出 schema 精简——删除自由文本的 `masteryProfile`；`relatedProblems` 由
 *        「模型自报题目名与难度」改为「只给平台/题号/理由，题目名与难度由本地候选集回填」，
 *        编造题号在解析层剔除。组装结果一并返回候选集，供白名单校验同源使用。
 */
export const PROMPT_VERSION = 7;

export type BuildAnalysisMessagesInput = {
	submissions: readonly Submission[];
	stats: SubmissionStats;
	/**
	 * 用户画像；`null` 表示本机尚未填写。
	 * 未填写时不注入「用户画像」小节，并在 user content 中显式说明，避免模型臆测。
	 */
	profile: UserProfile | null;
	/**
	 * 教练知识库；不接受 `null`——它是应用自带的常量数据，任何运行环境下都存在。
	 * 知识库内容变化通过 `KB_VERSION` 反映在分析指纹上。
	 */
	kb: KnowledgeBase;
	previousResult?: AnalysisResult | null;
	/**
	 * 注入预算（token）。仅用于收紧题单展开规模，不改变 prompt 模板本身。
	 * 未设置时按常量上限展开。
	 */
	contextBudget?: number;
	/**
	 * 用户问题。体检模式不传，按难度带展开题单；
	 * 咨询模式传入问题后按命中展开，且不受难度带限制。
	 */
	query?: string | null;
};

const SYSTEM_PROMPT = [
	'你是一位算法竞赛教练，负责根据用户的完整提交记录给出下一阶段的训练建议。',
	'',
	'只输出一个 JSON 对象，不要输出 Markdown 代码块、说明文字或任何 JSON 之外的字符。',
	'',
	'输出结构：',
	'{',
	'  "summary": "对当前水平的简要总结",',
	'  "suggestions": [',
	'    {',
	'      "category": "巩固旧知识点 | 接触新知识点 | 提高难度 | 同水平变体 | 重做旧题 | other",',
	'      "title": "一句话建议",',
	'      "detail": "可选的展开说明",',
	'      "relatedProblems": [',
	'        { "platform": "Luogu", "id": "P1001", "reason": "这道题能练到什么" }',
	'      ],',
	'      "basis": "这条建议依据的统计数字或提交记录"',
	'    }',
	'  ],',
	'  "followUp": [',
	'    {',
	'      "suggestionRef": "上一轮建议的 title",',
	'      "status": "not-done | in-progress | done",',
	'      "comments": "对完成情况的点评"',
	'    }',
	'  ]',
	'}',
	'',
	'规则：',
	'- category 只能使用上面列出的值；无法归类时使用 "other"。',
	'- suggestions 按优先级从高到低排列，数量根据数据决定，不要为了凑数而编造。',
	'- relatedProblems 可以为空数组；其中的题号只能来自输入中出现过的「平台/题号」——被展开的题单题目清单，以及提交记录里的题目。禁止编造题号，不确定时宁可少引用几道。',
	'- relatedProblems 只需要 platform、id 与 reason：题目名与逐题难度由本地回填，不要凭印象输出它们。',
	'- 除 category 为「重做旧题」外，不要把用户已经 AC 的题目放进 relatedProblems。',
	'- 总结与建议要具体到可执行，不要写「继续努力」这类无法据以行动的话。',
	'- basis 必须引用输入中的具体事实，例如某类 verdict 的次数、AC 率、某段时间的提交数或具体题目，不要空泛描述。',
	'- 如果输入包含上一轮分析结果，它会在前一条 assistant 消息中；请为上一轮每条 suggestion 输出一条 followUp，suggestionRef 使用对应的 title。',
	'- 如果没有上一轮分析结果，省略 followUp 字段。',
	'- 不要编造输入中不存在的提交记录或题目；信息不足时给出更少但更可靠的建议。',
	'- 提交记录里的 pseudonym 是本地生成的伪 ID（形如 S1a2b3c4d5e6f），不是平台上的真实提交编号；引用某条提交时使用它，不要猜测或编造真实编号。',
	'- 如果提供了用户画像：称呼用户时使用 displayName（为空则用 "你"）；建议需结合其中声明的水平定位、专攻方向、短期与长期目标以及补充说明。',
	'- 画像里的「每周可投入题量」是推荐量的上限：一周的建议题量不要明显超出它，除非明确说明这是可选的加练。',
	'- 画像信息不足时按通用教练口吻给出建议，不要编造画像中不存在的信息。',
	'- 输入中的「教练知识库」是教练团队维护的参考知识：给建议时应优先利用其中的技巧与题单，引用时在 basis 中写明条目 id（形如 [tip-xxx]、[pack-xxx]）。',
	'- 禁止编造知识库中不存在的技巧条目、题单或题号；知识库未覆盖的内容可以按通用教练知识作答，但不要伪装成知识库条目。',
	'- 题单的难度中位/四分位用于判断是否匹配用户当前水平：请与「统计数据」里的 acceptedByDifficulty（按题目去重的 AC 难度分布）对照，不要做跨平台难度换算——洛谷 1–8 的档位与 Codeforces rating 语义不同。',
	'- 只有被展开的题单才附带题目清单；引用未展开的题单时只能写 id、标签与难度分布，禁止编造题号。',
].join('\n');

/** 画像字段留空时的占位，避免模型把空字符串当成「用户叫这个名字」 */
const PROFILE_EMPTY_FIELD = '（未填写）';

function formatProfileField(value: string): string {
	const trimmed = value.trim();

	return trimmed === '' ? PROFILE_EMPTY_FIELD : trimmed;
}

function formatTags(tags: readonly string[]): string {
	return tags.length === 0 ? '（无）' : tags.join('、');
}

/**
 * 画像小节。`null` 时整节省略，但必须在 user content 中显式声明，
 * 否则模型可能在没有任何画像信息的情况下编造称呼或目标。
 *
 * 结构化字段渲染成一句句自然语言，而不是丢一段 JSON：模型对「每周可投入题量：约 40 道」
 * 的响应比 `{"weeklyProblems":40}` 更稳定，也更容易在建议里复述这个约束。
 */
export function buildProfileSection(profile: UserProfile | null): string[] {
	if (profile === null) {
		return [
			'本次未提供用户画像：请按通用教练口吻给出建议，不要假设用户的身份、目标或时间安排。',
			'',
		];
	}

	return [
		'## 用户画像',
		`- 称呼：${formatProfileField(profile.displayName)}`,
		`- 水平定位：${PROFILE_LEVEL_LABELS[profile.level]}`,
		`- 专攻方向 / 薄弱点：${formatProfileField(profile.focus)}`,
		`- 短期目标：${formatProfileField(profile.shortTermGoal)}`,
		`- 长期目标：${formatProfileField(profile.longTermGoal)}`,
		`- 每周可投入题量：${formatWeeklyProblems(profile.weeklyProblems)}`,
		`- 补充说明：${formatProfileField(profile.notes)}`,
		'',
	];
}

/** 题量是数字，直接给值；未填写时与其它字段一样用占位，避免模型把它读成 0 道 */
function formatWeeklyProblems(value: number | null): string {
	return value === null ? PROFILE_EMPTY_FIELD : `约 ${String(value)} 道`;
}

function formatDifficulty(summary: KbPackSummary): string {
	if (summary.difficulty === null) {
		return '（无统一难度数据）';
	}

	const { median, p25, p75, min, max, levels } = summary.difficulty;
	const distribution = levels.map(({ level, count }) => `${level}:${count}`).join(' ');

	return `中位 ${median}，四分位 ${p25}–${p75}，跨度 ${min}–${max}；分布 ${distribution}`;
}

/**
 * 知识库小节：技巧按检索结果注入（体检为全量），题单给摘要
 * （题数、难度分布、知识点构成）与「按依据展开」的题目清单。
 *
 * 题目名与难度**不进** prompt 的题目清单：它们对「推荐哪类题」没有增量信息，却容易被模型
 * 当成用户已有的做题历史。难度只以题单级分布出现，避免逐题难度被当成事实引用。
 */
export function buildKnowledgeBaseSection(retrieval: KbRetrieval): string[] {
	const { plans, tips, expandedIds, queryTerms } = retrieval;
	const hasQuery = queryTerms.length > 0;
	const lines: string[] = [
		'## 教练知识库',
		'以下条目由教练团队维护，id 用于引用；给建议时应优先复用其中的做法与题单。',
		'',
		`### 技巧（${tips.length} 条）`,
	];

	if (tips.length === 0) {
		lines.push(hasQuery
			? '（本次没有技巧条目命中你的问题）'
			: '（知识库暂未收录技巧条目）');
	}

	for (const tip of tips) {
		lines.push(
			`- [${tip.id}] ${tip.title}`,
			`  标签：${formatTags(tip.tags)}`,
			...tip.body.split(/\r?\n/).map((line) => `  ${line}`),
		);
	}

	lines.push('', `### 题单数据包（${plans.length} 个）`);

	if (plans.length === 0) {
		lines.push('（知识库暂未收录题单）');
		lines.push('');
		return lines;
	}

	lines.push('难度用平台自身的刻度（洛谷为 1–8 的档位，Codeforces 为 rating 数值），不同平台不可换算。');
	lines.push('难度分布与知识点均由题目表自动统计：中位/四分位是序数分位（取累计题数首次达到该比例的档位），分布写成「难度:题数」。');
	lines.push(describeExpansion(expandedIds, hasQuery));
	lines.push('');

	for (const plan of plans) {
		lines.push(...packLines(plan));
	}

	// 末尾留一个空行，让下一个「## 」小节与知识库内容分开
	lines.push('');

	return lines;
}

function describeExpansion(expandedIds: readonly string[], hasQuery: boolean): string {
	if (expandedIds.length === 0) {
		return hasQuery
			? '本次没有题单命中你的问题，因此未展开任何题目清单：只能引用题单 id、标签与难度分布，不要编造题号。'
			: '本次没有题单进入你的难度带，因此未展开任何题目清单：只能引用题单 id、标签与难度分布，不要编造题号。';
	}

	if (hasQuery) {
		return `已按你的问题命中展开 ${expandedIds.length} 个题单的题目清单（${expandedIds.join('、')}）；它们可能超出你当前的难度带，请结合各自的难度分布判断是否合适；其余题单只有摘要，引用时同样不要编造题号。`;
	}

	return `已按你的 AC 难度分布展开 ${expandedIds.length} 个题单的题目清单（${expandedIds.join('、')}）；其余题单只有摘要，引用时同样不要编造题号。`;
}

function packLines(plan: KbPackPlan): string[] {
	const { pack, summary } = plan;
	const lines = [
		`- [${pack.id}] ${pack.name}（${pack.problems.length} 题）`,
		`  标签：${formatTags(pack.tags)}`,
		`  难度：${formatDifficulty(summary)}`,
	];

	if (summary.topics.length > 0) {
		lines.push(`  知识点：${summary.topics.map((topic) => `${topic.name} ${topic.count}`).join('、')}`);
	}

	if (pack.description.trim() !== '') {
		lines.push(`  说明：${pack.description}`);
	}

	if (!plan.expanded) {
		return lines;
	}

	lines.push('  题目（平台/题号 · 知识点）：');

	if (pack.problems.length === 0) {
		lines.push('    （空题单）');
	}

	for (const problem of pack.problems) {
		const topics = problem.topics.length === 0 ? '未标注' : problem.topics.join('、');

		lines.push(`    - ${problem.platform}/${problem.id} · ${topics}`);
	}

	return lines;
}

/** 统计数据小节：现算的统计快照，模型判断难度带与薄弱点的主要依据 */
export function buildStatsSection(stats: SubmissionStats): string[] {
	return [
		'## 统计数据',
		'```json',
		JSON.stringify(stats, null, 2),
		'```',
		'',
	];
}

/**
 * 提交记录小节。
 *
 * 记录正文经过脱敏：`submitId` 换成稳定的本地伪 ID（见 `anonymize.ts`），其余字段原样保留。
 * 标题行格式是 `PromptInspectorPanel` 折叠逻辑的锚点，改动需同步。
 */
export function buildSubmissionsSection(submissions: readonly Submission[]): string[] {
	return [
		`## 全量提交记录（${submissions.length} 条）`,
		'每条记录的 pseudonym 是本地生成的伪 ID，仅用于在本次分析内指代同一条提交，不是平台上的真实提交编号。',
		'```json',
		JSON.stringify(redactSubmissions(submissions)),
		'```',
		'',
	];
}

export type AnalysisAssembly = {
	messages: ChatMessage[];
	/** 本次允许模型引用的题目：`Platform/id` → 候选 */
	candidates: Map<string, AnalysisCandidate>;
};

function buildUserContent(
	submissions: readonly Submission[],
	stats: SubmissionStats,
	profile: UserProfile | null,
	retrieval: KbRetrieval,
	hasPreviousResult: boolean,
): string {
	const parts = [
		// 画像放在统计数据之前：模型先建立「为谁、为什么练」的上下文，再看数字
		...buildProfileSection(profile),
		...buildKnowledgeBaseSection(retrieval),
		...buildStatsSection(stats),
		...buildSubmissionsSection(submissions),
	];

	parts.push(
		hasPreviousResult
			? '上一条 assistant 消息是上一轮分析结果，请结合它生成新一轮结果并填写 followUp。'
			: '本次没有上一轮分析结果，请省略 followUp 字段。',
		'请只输出符合要求的 JSON。',
	);

	return parts.join('\n');
}

/**
 * 本次允许引用的题目：被展开的知识库题单 ∪ 提交记录里的题目。
 *
 * 与 prompt 注入同源——解析层的白名单必须来自同一次组装，否则要么把合法引用
 * 误判成幻觉，要么放过编造。知识库题单优先：它带知识点标注，界面上也更好解释来源。
 */
function collectCandidates(
	retrieval: KbRetrieval,
	submissions: readonly Submission[],
): Map<string, AnalysisCandidate> {
	const candidates = new Map<string, AnalysisCandidate>();

	for (const plan of retrieval.plans) {
		if (!plan.expanded) {
			continue;
		}

		for (const problem of plan.pack.problems) {
			const key = problemKey(problem);

			if (!candidates.has(key)) {
				candidates.set(key, {
					problem,
					source: plan.pack.id,
					sourceKind: 'kb-pack',
				});
			}
		}
	}

	for (const submission of submissions) {
		const key = problemKey(submission.problem);

		if (!candidates.has(key)) {
			candidates.set(key, {
				problem: submission.problem,
				source: 'submission',
				sourceKind: 'submission',
			});
		}
	}

	return candidates;
}

export function buildAnalysisMessages({
	submissions,
	stats,
	profile,
	kb,
	previousResult,
	contextBudget,
	query,
}: BuildAnalysisMessagesInput): AnalysisAssembly {
	const hasPreviousResult = previousResult !== undefined && previousResult !== null;
	const retrieval = retrieveKb({ kb, stats, query, contextBudget });
	const messages: ChatMessage[] = [
		{ role: 'system', content: SYSTEM_PROMPT },
	];

	if (hasPreviousResult) {
		messages.push({
			role: 'assistant',
			content: JSON.stringify(previousResult, null, 2),
		});
	}

	messages.push({
		role: 'user',
		content: buildUserContent(
			submissions,
			stats,
			profile,
			retrieval,
			hasPreviousResult,
		),
	});

	return { messages, candidates: collectCandidates(retrieval, submissions) };
}

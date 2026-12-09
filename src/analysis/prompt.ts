import type { AnalysisCandidate, AnalysisResult } from '../domain/analysis';
import type { AdviceLedgerEntry } from '../domain/advice-ledger';
import type { KbPackSummary, KnowledgeBase } from '../domain/kb';
import type { Platform } from '../domain/platform';
import { problemKey } from '../domain/problem';
import {
	PROFILE_GOAL_LABELS,
	PROFILE_LEVEL_LABELS,
	type UserProfile,
} from '../domain/profile';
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
import { retrieveKb, type KbPackPlan, type KbRetrieval } from './kb-retrieve';
import { sortByRecency } from './submission-window';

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
 * - v8：新增「训练目标与平台策略」小节（目标决定平台广度与是否建议打比赛）、
 *        「已给过的建议」台账（同一建议不重复提）、比赛参与统计的使用规则；
 *        删除「重做旧题」类目。
 * - v9：统计数据新增 codeHabit 维度（各平台语言分布与 AC 题目源码字节数的分位），
 *        并补充「元数据层答不了源码层问题」的使用规则。
 * - v10：提交记录小节不再全量注入，改为按注入预算取最近 N 条（`budget.ts` 统一分配
 *        固定成本 / 题单展开 / 提交记录），标题行写明「注入条数 / 本机总数」；
 *        候选集随之只覆盖注入过的题目，规则区补充「没注入的记录不等于不存在」。
 */
export const PROMPT_VERSION = 10;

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
	 * 已给建议台账（按时间升序的历次体检汇总）。省略或空数组表示这是第一次体检。
	 * 见 `domain/advice-ledger.ts`：它的作用是让模型知道哪些建议已经提过，别再端一遍。
	 */
	adviceLedger?: readonly AdviceLedgerEntry[];
	/**
	 * 注入预算（token）。它是**整个 user content 的总预算**，不是题单展开的专用预算：
	 * 组装层先扣掉固定成本，再把余量分给题单展开与提交记录（见 `budget.ts`）。
	 * 未设置时按常量上限展开、不裁剪提交记录。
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
	'      "category": "巩固旧知识点 | 接触新知识点 | 提高难度 | 同水平变体 | other",',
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
	'- 不要把用户已经 AC 的题目放进 relatedProblems；做错或未通过的题可以引用，用于「巩固旧知识点」。',
	'- 不要建议用户重做已经 AC 的旧题：新题会自然覆盖旧知识点，重做只会消耗新鲜感。',
	'- 总结与建议要具体到可执行，不要写「继续努力」这类无法据以行动的话。',
	'- basis 必须引用输入中的具体事实，例如某类 verdict 的次数、AC 率、某段时间的提交数或具体题目，不要空泛描述。',
	'- 「已给过的建议」里列出的条目**默认不再重复提出**：教练的义务是把建议提出来，提过一次就够了。',
	'- 只有当出现新的事实依据（例如同一薄弱点在新提交里再次暴露、或此前建议的前提已经变化）时才可重申，且必须在 basis 里写明为什么值得重申。',
	'- 如果确实没有新的可执行建议，suggestions 可以很少甚至只给总结；宁可少给，也不要把旧建议换个说法再端一遍。',
	'- 「训练目标与平台策略」决定平台广度与是否建议打比赛：目标是蓝桥杯这类省赛/校赛时，不要把「换平台」「去打比赛」本身当成建议；目标是 XCPC 时，必须检查参赛频率，必要时把「打比赛或 VP」作为高优先级建议。',
	'- 「统计数据」里的 contest 维度只覆盖能判定比赛与否的平台（洛谷 / Codeforces / CFGym）。undeterminedPlatforms 里的平台**无法判断**用户是否打过比赛，不要因为它们没有比赛记录就断言用户没打比赛。',
	'- 「统计数据」里的 codeHabit 维度只来自提交列表的元数据（语言与源码字节数），**不包含任何源码**：它能支撑「是否长期固定用同一种语言」「代码规模偏大还是偏小」这类判断，但**不能**用来断言用户压行、命名随意、缺少注释或用逗号代替分号——那些必须读源码才能看出来，本次输入里没有。',
	'- codeHabit.codeLength 的单位是**字节**，不是行数也不是 token 数；它与题目难度强相关，跨题不可比，因此只适合看同一平台内的相对量级，不要拿它跨平台比较，也不要把「字节数偏大」直接等同于「代码写得啰嗦」。',
	'- codeHabit.platformsWithoutMetrics 里的平台没有任何执行特征数据（平台不提供，或本机记录尚未重新同步）。那表示**没有数据**，不表示用户只用一种语言或代码很短，不要据此下任何结论。',
	'- 不要因为输入里多了 codeHabit 就专门凑一条「注意代码风格」的建议：只有当它显示出具体异常（例如同一场比赛里临时换语言、或长期在两种语言间摇摆）时才值得提，且必须在 basis 里写出具体数字。',
	'- 如果输入包含上一轮分析结果，它会在前一条 assistant 消息中；请为上一轮每条 suggestion 输出一条 followUp，suggestionRef 使用对应的 title。',
	'- 如果没有上一轮分析结果，省略 followUp 字段。',
	'- 不要编造输入中不存在的提交记录或题目；信息不足时给出更少但更可靠的建议。',
	'- 提交记录里的 pseudonym 是本地生成的伪 ID（形如 S1a2b3c4d5e6f），不是平台上的真实提交编号；引用某条提交时使用它，不要猜测或编造真实编号。',
	'- 输入里的提交记录只包含最近一部分（标题行写明了注入条数与本机总数）：判断长期趋势请依据「统计数据」，不要把没注入的记录当成不存在，也不要因为某道题没出现在记录里就断言用户没做过。',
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

/**
 * 训练目标与平台策略小节。
 *
 * 目标决定两件靠自由文本推不稳的事：**该在几个平台练**、**该不该打比赛**。
 * 蓝桥杯在洛谷单平台刷专题就够了，把「去 Codeforces 开号」当成建议是噪音；
 * XCPC 反过来——只在一个平台刷题会在赛场上不适应，且不参赛就拿不到赛制经验。
 *
 * 平台清单取自本机提交记录：模型需要知道用户**当前**覆盖了哪些平台，
 * 才能判断「拓宽平台」这条建议是空话还是真的缺一块。
 */
export function buildGoalSection(
	profile: UserProfile | null,
	platforms: readonly Platform[],
): string[] {
	const goal = profile?.goal ?? 'unspecified';
	const coverage = platforms.length === 0 ? '（暂无提交记录）' : platforms.join('、');

	const lines = [
		'## 训练目标与平台策略',
		`- 训练目标：${PROFILE_GOAL_LABELS[goal]}`,
		`- 用户当前有提交记录的平台：${coverage}`,
	];

	if (goal === 'lanqiao') {
		lines.push(
			'- 该目标对应的训练方式：以洛谷单平台的专题题单为主即可，不必为了「拓宽平台」新开账号；把精力放在基础算法的熟练度与常见模板的默写上。',
			'- 仍然可以推荐 Codeforces / AtCoder 的题，但只在它们明显更合适时提及，不要把「换平台」本身写成一条建议，也不要催用户去打比赛。',
		);
	} else if (goal === 'xcpc') {
		lines.push(
			'- 该目标对应的训练方式：训练平台需要覆盖 Codeforces、AtCoder 与牛客竞赛（必要时补 QOJ / CFGym）。赛制、题风与难度分布都不同，长期只在单一平台刷题会在赛场上不适应。',
			'- 必须定期打比赛：正式参赛或 VP（虚拟参赛）都算，VP 是时间冲突时的低成本替代。请依据「统计数据」里的 contest 维度判断参赛频率是否足够；场次偏少或距上次比赛过久时，这应当是本轮优先级最高的建议之一。',
			'- 队伍协作场景下，代码可读性也是训练目标的一部分：队友需要读你的代码来 debug，压行、缺少注释、变量命名随意都会拖慢全队。',
		);
	} else {
		lines.push(
			'- 目标未落在已知赛制上：按通用教练口吻给建议，不要假设用户需要拓宽平台或打比赛。',
			'- 如果「统计数据」显示长期只在单一平台练习，可以顺带提一句，但不要把它当成主要建议。',
		);
	}

	lines.push('');

	return lines;
}

/**
 * 已给建议台账小节。
 *
 * 空台账也要显式声明「这是第一次体检」——否则模型无从区分「没提过」与「没注入」。
 */
export function buildAdviceLedgerSection(
	ledger: readonly AdviceLedgerEntry[],
): string[] {
	if (ledger.length === 0) {
		return [
			'## 已给过的建议',
			'（这是第一次体检，此前没有提过任何建议。）',
			'',
		];
	}

	const lines = [
		'## 已给过的建议',
		'以下建议在此前的体检里已经提过。默认不要再重复提出；确有新事实时才能重申，并在 basis 里说明理由。',
		'',
	];

	for (const entry of ledger) {
		const status = entry.lastStatus === null ? '未跟进' : FOLLOW_UP_STATUS_TEXT[entry.lastStatus];
		const repeats = entry.timesGiven > 1 ? `，已重复 ${String(entry.timesGiven)} 次` : '';

		lines.push(
			`- [${entry.category}] ${entry.title}（首次 ${entry.firstGivenDate}，最近 ${entry.lastGivenDate}${repeats}；上次跟进：${status}）`,
		);
	}

	lines.push('');

	return lines;
}

const FOLLOW_UP_STATUS_TEXT: Record<'not-done' | 'in-progress' | 'done', string> = {
	'not-done': '未开始',
	'in-progress': '进行中',
	done: '已完成',
};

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
 *
 * `submissions` 是**按预算裁剪后**的注入集合，`total` 是本机总数：
 * 两者不一致时必须显式声明「更早的没注入」，否则模型会把「没看到」读成「没做过」。
 */
export function buildSubmissionsSection(
	submissions: readonly Submission[],
	total: number,
): string[] {
	const heading = `## 最近提交记录（${submissions.length} 条 / 共 ${total} 条）`;

	if (submissions.length === 0) {
		return [
			heading,
			total === 0
				? '本机还没有提交记录：本次分析只能依据知识库与用户画像作答，不要假设用户做过哪些题。'
				: '本次注入预算不足以容纳任何提交记录：只能依据「统计数据」、知识库与用户画像作答，不要假设用户做过哪些题，也不要引用提交记录里的题号。',
			// 空数组也保留围栏：`PromptInspectorPanel` 的折叠逻辑按围栏定位，
			// 少了它检查器会退回展示整段原文
			'```json',
			'[]',
			'```',
			'',
		];
	}

	const lines = [
		heading,
		'每条记录的 pseudonym 是本地生成的伪 ID，仅用于在本次分析内指代同一条提交，不是平台上的真实提交编号。',
	];

	if (submissions.length < total) {
		lines.push(
			'更早的提交没有注入：判断长期趋势请依据「统计数据」，不要把没注入的记录当成不存在，也不要因为某道题没出现在记录里就断言用户没做过。',
		);
	}

	lines.push('```json', JSON.stringify(redactSubmissions(submissions)), '```', '');

	return lines;
}

export type AnalysisAssembly = {
	messages: ChatMessage[];
	/** 本次允许模型引用的题目：`Platform/id` → 候选 */
	candidates: Map<string, AnalysisCandidate>;
	/** 本次注入的预算核算结果；调用方据此在发请求前拦截超预算的情况 */
	budget: BudgetReport;
};

/** 本机提交记录覆盖到的平台，按平台名升序去重 */
function collectPlatforms(submissions: readonly Submission[]): Platform[] {
	return [...new Set(submissions.map((submission) => submission.platform))].sort(
		(left, right) => (left < right ? -1 : left > right ? 1 : 0),
	);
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
	adviceLedger = [],
	contextBudget,
	query,
}: BuildAnalysisMessagesInput): AnalysisAssembly {
	const hasPreviousResult = previousResult !== undefined && previousResult !== null;
	const previousContent = hasPreviousResult ? JSON.stringify(previousResult, null, 2) : '';

	// 画像放在统计数据之前：模型先建立「为谁、为什么练」的上下文，再看数字。
	// 这四组连同 system 提示与上一轮结果都是固定成本——不可裁剪，先量出来扣掉。
	// 注意小节顺序仍按「画像 → 目标 → 知识库 → 统计 → 提交记录 → 台账」组装，
	// 固定成本只是**测量时**分组，不能因此把统计提到知识库前面。
	const profileLines = buildProfileSection(profile);
	const goalLines = buildGoalSection(profile, collectPlatforms(submissions));
	const statsLines = buildStatsSection(stats);
	// 台账放最后：它直接约束输出，靠近生成位置时最不容易被忽略
	const tailLines = [
		...buildAdviceLedgerSection(adviceLedger),
		hasPreviousResult
			? '上一条 assistant 消息是上一轮分析结果，请结合它生成新一轮结果并填写 followUp。'
			: '本次没有上一轮分析结果，请省略 followUp 字段。',
		'请只输出符合要求的 JSON。',
	];
	const fixedTokens = estimateTokens(SYSTEM_PROMPT)
		+ estimateTokens(previousContent)
		+ [profileLines, goalLines, statsLines, tailLines].reduce(
			(sum, lines) => sum + estimateTokens(lines.join('\n')),
			0,
		);
	const variableBudget = resolveVariableBudget(contextBudget, fixedTokens);

	// 先划一块给题单展开，量出真实用量，剩下的全给提交记录：
	// 题单没展开时提交记录能拿满，展开得再多也不会把提交记录挤到零。
	const retrieval = retrieveKb({
		kb,
		stats,
		query,
		expansionBudget: variableBudget === null
			? undefined
			: variableBudget * EXPANSION_BUDGET_RATIO,
	});
	const kbLines = buildKnowledgeBaseSection(retrieval);
	const submissionBudget = variableBudget === null
		? null
		: Math.max(0, variableBudget - estimateTokens(kbLines.join('\n')));
	const injected = pickWithinBudget(
		sortByRecency(submissions),
		submissionBudget,
		// +1 是数组里分隔两条记录的逗号；小节标题与围栏的固定开销由 BUDGET_GUARD_RATIO 的余量吸收
		(submission) => estimateTokens(JSON.stringify(redactSubmission(submission))) + 1,
	);

	const messages: ChatMessage[] = [
		{ role: 'system', content: SYSTEM_PROMPT },
	];

	if (hasPreviousResult) {
		messages.push({ role: 'assistant', content: previousContent });
	}

	messages.push({
		role: 'user',
		content: [
			...profileLines,
			...goalLines,
			...kbLines,
			...statsLines,
			...buildSubmissionsSection(injected, submissions.length),
			...tailLines,
		].join('\n'),
	});

	return {
		messages,
		// 白名单必须与注入同源：裁剪后没注入的题目不允许被引用
		candidates: collectCandidates(retrieval, injected),
		budget: buildBudgetReport({
			budget: contextBudget,
			messages,
			injectedSubmissions: injected.length,
			totalSubmissions: submissions.length,
		}),
	};
}

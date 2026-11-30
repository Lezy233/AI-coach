import type { AnalysisResult } from '../domain/analysis';
import type { KnowledgeBase } from '../domain/kb';
import type { UserProfile } from '../domain/profile';
import type { SubmissionStats } from '../domain/stats';
import type { Submission } from '../domain/submission';
import type { ChatMessage } from './client';

/**
 * Prompt 版本号。
 *
 * 任何会影响模型输出的改动——修改 SYSTEM_PROMPT、
 * 调整 buildUserContent 的字段或结构——都必须手动 +1。
 * 该版本号会进入分析指纹，用来让旧的分析结果失效并触发重新生成。
 *
 * 变更记录：
 * - v2：注入「用户画像」小节；
 * - v3：注入「教练知识库」小节（技巧全量 + 题单映射），并补充知识库使用规则。
 */
export const PROMPT_VERSION = 3;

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
	'        { "platform": "Luogu", "id": "P1001", "name": "题目名", "difficulty": 1 }',
	'      ],',
	'      "basis": "这条建议依据的统计数字或提交记录"',
	'    }',
	'  ],',
	'  "masteryProfile": "可选的知识点掌握情况",',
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
	'- relatedProblems 可以为空数组；其中的 platform 必须是合法平台，difficulty 可以是 null。',
	'- basis 必须引用输入中的具体事实，例如某类 verdict 的次数、AC 率、某段时间的提交数或具体题目，不要空泛描述。',
	'- 如果输入包含上一轮分析结果，它会在前一条 assistant 消息中；请为上一轮每条 suggestion 输出一条 followUp，suggestionRef 使用对应的 title。',
	'- 如果没有上一轮分析结果，省略 followUp 字段。',
	'- 不要编造输入中不存在的提交记录或题目；信息不足时给出更少但更可靠的建议。',
	'- 如果提供了用户画像：称呼用户时使用 displayName（为空则用 "你"）；建议需结合 goal 与 notes 中声明的目标与约束。',
	'- 画像信息不足时按通用教练口吻给出建议，不要编造画像中不存在的信息。',
	'- 输入中的「教练知识库」是教练团队维护的参考知识：给建议时应优先利用其中的技巧与题单，引用时在 basis 中写明条目 id（形如 [tip-xxx]、[pack-xxx]）。',
	'- 禁止编造知识库中不存在的技巧条目、题单或题号；知识库未覆盖的内容可以按通用教练知识作答，但不要伪装成知识库条目。',
	'- category 的取值与 followUp 的填写规则保持不变，仍按上面的约定执行。',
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
 */
function buildProfileSection(profile: UserProfile | null): string[] {
	if (profile === null) {
		return [
			'本次未提供用户画像：请按通用教练口吻给出建议，不要假设用户的身份、目标或时间安排。',
			'',
		];
	}

	return [
		'## 用户画像',
		`- 称呼：${formatProfileField(profile.displayName)}`,
		`- 练习目标：${formatProfileField(profile.goal)}`,
		`- 补充说明：${formatProfileField(profile.notes)}`,
		'',
	];
}

/**
 * 知识库小节：技巧全量展开（title + body + tags），题单包只给
 * name/description/tags/题数 与题目的 platform/id/topics 映射。
 *
 * 题目名与难度**不进** prompt：它们对「推荐哪类题」没有增量信息，却容易被模型
 * 当成用户已有的做题历史，或在 basis 里编造难度依据。
 */
function buildKnowledgeBaseSection(kb: KnowledgeBase): string[] {
	const lines: string[] = [
		'## 教练知识库',
		'以下条目由教练团队维护，id 用于引用；给建议时应优先复用其中的做法与题单。',
		'',
		`### 技巧（${kb.tips.length} 条）`,
	];

	if (kb.tips.length === 0) {
		lines.push('（知识库暂未收录技巧条目）');
	}

	for (const tip of kb.tips) {
		lines.push(
			`- [${tip.id}] ${tip.title}`,
			`  标签：${formatTags(tip.tags)}`,
			...tip.body.split(/\r?\n/).map((line) => `  ${line}`),
		);
	}

	lines.push('', `### 题单数据包（${kb.packs.length} 个）`);

	if (kb.packs.length === 0) {
		lines.push('（知识库暂未收录题单）');
	}

	for (const pack of kb.packs) {
		lines.push(
			`- [${pack.id}] ${pack.name}（${pack.problems.length} 题）`,
			`  标签：${formatTags(pack.tags)}`,
		);

		if (pack.description.trim() !== '') {
			lines.push(`  说明：${pack.description}`);
		}

		lines.push('  题目（平台/题号 · 知识点）：');

		if (pack.problems.length === 0) {
			lines.push('    （空题单）');
		}

		for (const problem of pack.problems) {
			const topics = problem.topics.length === 0 ? '未标注' : problem.topics.join('、');

			lines.push(`    - ${problem.platform}/${problem.id} · ${topics}`);
		}
	}

	// 末尾留一个空行，让下一个「## 」小节与知识库内容分开
	lines.push('');

	return lines;
}

function buildUserContent(
	submissions: readonly Submission[],
	stats: SubmissionStats,
	profile: UserProfile | null,
	kb: KnowledgeBase,
	hasPreviousResult: boolean,
): string {
	const parts = [
		// 画像放在统计数据之前：模型先建立「为谁、为什么练」的上下文，再看数字
		...buildProfileSection(profile),
		...buildKnowledgeBaseSection(kb),
		'## 统计数据',
		'```json',
		JSON.stringify(stats, null, 2),
		'```',
		'',
		`## 全量提交记录（${submissions.length} 条）`,
		'```json',
		JSON.stringify(submissions),
		'```',
		'',
	];

	parts.push(
		hasPreviousResult
			? '上一条 assistant 消息是上一轮分析结果，请结合它生成新一轮结果并填写 followUp。'
			: '本次没有上一轮分析结果，请省略 followUp 字段。',
		'请只输出符合要求的 JSON。',
	);

	return parts.join('\n');
}

export function buildAnalysisMessages({
	submissions,
	stats,
	profile,
	kb,
	previousResult,
}: BuildAnalysisMessagesInput): ChatMessage[] {
	const hasPreviousResult = previousResult !== undefined && previousResult !== null;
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
		content: buildUserContent(submissions, stats, profile, kb, hasPreviousResult),
	});

	return messages;
}

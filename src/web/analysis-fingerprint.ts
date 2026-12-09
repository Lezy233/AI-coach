import { PROMPT_VERSION } from '../analysis/prompt'
import type { AdviceLedgerEntry } from '../domain/advice-ledger'
import type { AnalysisResult } from '../domain/analysis'
import type { UserProfile } from '../domain/profile'
import type { Submission } from '../domain/submission'
import { KB_VERSION } from '../kb'
import type { AIConfig } from './ai-providers'
import { resolveBaseUrl } from './ai-providers'

export type AnalysisFingerprintInput = {
	submissions: readonly Submission[]
	config: AIConfig
	/**
	 * 注入 prompt 的用户画像；`null` 表示本机尚未填写。
	 * 必填而非可选：漏传会让「改了画像却复用旧结果」重新发生。
	 */
	profile: UserProfile | null
	/**
	 * 作为 assistant 消息注入的上一轮结果；`null` 表示没有上一轮。
	 * 同样必填：备份恢复、整体清空都会改变它。
	 */
	previousResult: AnalysisResult | null
	/**
	 * 已给建议台账。
	 *
	 * 它由历次体检派生，会随历史增长而变化——而历史一变，模型「别重复提」的约束也跟着变。
	 * 不进指纹的话，新增一轮体检后输入看似没变、实际 prompt 已经不同，却仍会复用旧结果。
	 */
	adviceLedger: readonly AdviceLedgerEntry[]
	/**
	 * 知识库版本，默认取应用内置知识库。
	 * 只有测试、或将来支持替换知识库时才显式传入——正常路径永远是模块常量，
	 * 避免调用方传错版本导致「输入没变却重复调用模型」。
	 */
	kbVersion?: string
}

function canonicalSubmission(submission: Submission): Record<string, unknown> {
	return {
		platform: submission.platform,
		submitId: submission.submitId,
		submitTime: submission.submitTime.toISOString(),
		submitStatus: submission.submitStatus,
		submitScore: submission.submitScore,
		submitContest: submission.submitContest,
		problem: {
			platform: submission.problem.platform,
			id: submission.problem.id,
			name: submission.problem.name,
			difficulty: submission.problem.difficulty,
			// 标签会随 problem 一起进 prompt，因此必须进指纹：
			// 否则「补了标签却复用旧结果」会让体检看起来没生效
			tags: submission.problem.tags,
		},
		// metrics 不逐条进 prompt，但会聚合成 stats.codeHabit 注入。
		// 重新同步补回执行特征后 stats 会变，指纹必须跟着变，否则会复用旧结果。
		metrics: submission.metrics,
	}
}

/**
 * 画像按「prompt 里实际渲染出的内容」规范化，与 `buildProfileSection` 保持一致：
 * 文本字段 trim（空白串与空串渲染结果相同），且**不含 `updatedAt`**——
 * 原样保存一次不该让已有结果失效。
 *
 * `level` 与 `weeklyProblems` 原样入载荷：它们不是文本，trim 无意义，
 * 而档位或题量的变化确实会改变渲染出的句子。
 */
function canonicalProfile(profile: UserProfile | null): Record<string, unknown> | null {
	if (profile === null) {
		return null
	}

	return {
		displayName: profile.displayName.trim(),
		level: profile.level,
		goal: profile.goal,
		focus: profile.focus.trim(),
		shortTermGoal: profile.shortTermGoal.trim(),
		longTermGoal: profile.longTermGoal.trim(),
		weeklyProblems: profile.weeklyProblems,
		notes: profile.notes.trim(),
	}
}

/**
 * 指纹覆盖「会决定模型输出的一切输入」：
 * prompt 版本 + 知识库版本 + 提交记录快照 + 当前模型配置 + 画像 + 上一轮结果。
 * 与时间戳无关，因此提交顺序变化不会影响结果。
 *
 * 上一轮结果直接按对象序列化：注入 prompt 时用的是 `JSON.stringify(previousResult)`，
 * 两者保持同一种序列化口径，指纹才真正代表「发给模型的内容」。
 */
export function buildFingerprintPayload({
	submissions,
	config,
	profile,
	previousResult,
	adviceLedger,
	kbVersion = KB_VERSION,
}: AnalysisFingerprintInput): string {
	const ordered = [...submissions]
		.sort((a, b) => (
			a.platform === b.platform
				? a.submitId - b.submitId
				: a.platform.localeCompare(b.platform)
		))
		.map(canonicalSubmission)

	return JSON.stringify({
		// v6：提交记录新增 metrics（语言 / 耗时 / 内存 / 代码长度），会聚合成
		// stats.codeHabit 注入 prompt；载荷形状变了，旧指纹必须整体失效
		version: 6,
		// 修改 prompt 后必须让 PROMPT_VERSION +1，旧结果才会失效
		promptVersion: PROMPT_VERSION,
		// 知识库内任何条目改动都会改变 KB_VERSION，同样让旧结果失效
		kbVersion,
		model: {
			providerId: config.providerId,
			model: config.model,
			baseUrl: resolveBaseUrl(config),
			// 思考档位与预算档位都会改变实际发给模型的内容，必须进指纹，
			// 否则「调了参数却复用旧结果」会让人以为设置没生效。
			reasoningEffort: config.reasoningEffort ?? null,
			maxTokensTier: config.maxTokensTier ?? null,
			contextBudgetTier: config.contextBudgetTier ?? null,
		},
		profile: canonicalProfile(profile),
		previousResult,
		adviceLedger,
		submissions: ordered,
	})
}

function toHex(buffer: ArrayBuffer): string {
	return [...new Uint8Array(buffer)]
		.map((byte) => byte.toString(16).padStart(2, '0'))
		.join('')
}

/** 非安全上下文（http + 非 localhost）没有 crypto.subtle 时的兜底 */
function fallbackHash(payload: string): string {
	let hash = 0xcbf29ce484222325n

	for (let index = 0; index < payload.length; index += 1) {
		hash ^= BigInt(payload.charCodeAt(index))
		hash = BigInt.asUintN(64, hash * 0x100000001b3n)
	}

	return hash.toString(16)
}

/**
 * 计算输入指纹，用于「相同输入不重复调用模型」的判定。
 */
export async function computeAnalysisFingerprint(
	input: AnalysisFingerprintInput,
): Promise<string> {
	const payload = buildFingerprintPayload(input)
	const subtle = globalThis.crypto?.subtle

	if (subtle === undefined) {
		return `fnv1a-${fallbackHash(payload)}`
	}

	const digest = await subtle.digest(
		'SHA-256',
		new TextEncoder().encode(payload),
	)

	return toHex(digest)
}

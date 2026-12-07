import { PROMPT_VERSION } from '../analysis/prompt'
import type { Submission } from '../domain/submission'
import { KB_VERSION } from '../kb'
import type { AIConfig } from './ai-providers'
import { resolveBaseUrl } from './ai-providers'

export type AnalysisFingerprintInput = {
	submissions: readonly Submission[]
	config: AIConfig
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
		},
	}
}

/**
 * 指纹覆盖「会决定模型输出的一切输入」：
 * prompt 版本 + 知识库版本 + 提交记录快照 + 当前模型配置。
 * 与时间戳无关，因此提交顺序变化不会影响结果。
 */
export function buildFingerprintPayload({
	submissions,
	config,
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
		version: 1,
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

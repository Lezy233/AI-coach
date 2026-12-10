import { describe, expect, it } from 'vitest'
import type { AnalysisResult } from '../domain/analysis'
import type { UserProfile } from '../domain/profile'
import type { Submission } from '../domain/submission'
import { EMPTY_SUBMISSION_METRICS } from '../domain/submission'
import type { AIConfig } from './ai-providers'
import { PROMPT_VERSION } from '../analysis/prompt'
import { KB_VERSION } from '../kb'
import { buildFingerprintPayload, computeAnalysisFingerprint } from './analysis-fingerprint'

const config: AIConfig = {
	providerId: 'deepseek',
	apiKey: 'sk-test',
	model: 'deepseek-chat',
	anonymous: true,
}

function makeSubmission(overrides: Partial<Submission> = {}): Submission {
	return {
		platform: 'Luogu',
		submitId: 1,
		submitTime: new Date('2025-11-12T12:00:00.000Z'),
		submitStatus: 'AC',
		submitScore: 100,
		submitContest: null,
		problem: {
			platform: 'Luogu',
			id: 'P1001',
			name: 'A+B Problem',
			difficulty: 1,
			tags: [],
		},
		metrics: EMPTY_SUBMISSION_METRICS,
		...overrides,
	}
}

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
	return {
		displayName: '猫娘',
		level: 'competitive',
		goal: 'unspecified',
		focus: '图论与数据结构',
		shortTermGoal: '两周内过完线段树专题',
		longTermGoal: 'Codeforces 橙名',
		weeklyProblems: 40,
		notes: '每晚只有一小时',
		updatedAt: new Date('2025-11-30T00:00:00.000Z'),
		...overrides,
	}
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
}

/** 画像与上一轮结果在多数用例里都是「没有」，用基线省掉重复参数 */
function baseInput(overrides: Partial<Parameters<typeof computeAnalysisFingerprint>[0]> = {}) {
	return {
		submissions: [makeSubmission()],
		config,
		profile: null,
		previousResult: null,
		adviceLedger: [],
		...overrides,
	}
}

describe('computeAnalysisFingerprint', () => {
	it('相同输入得到相同指纹', async () => {
		const first = await computeAnalysisFingerprint(baseInput())
		const second = await computeAnalysisFingerprint(baseInput())

		expect(first).toBe(second)
		expect(first).toMatch(/^[0-9a-f]{64}$/)
	})

	it('提交顺序不影响指纹', async () => {
		const a = makeSubmission({ submitId: 1 })
		const b = makeSubmission({ submitId: 2 })

		const forward = await computeAnalysisFingerprint(baseInput({ submissions: [a, b] }))
		const backward = await computeAnalysisFingerprint(baseInput({ submissions: [b, a] }))

		expect(forward).toBe(backward)
	})

	it('提交内容变化会改变指纹', async () => {
		const base = await computeAnalysisFingerprint(baseInput())

		for (const changed of [
			makeSubmission({ submitStatus: 'WA' }),
			makeSubmission({ submitScore: 60 }),
			makeSubmission({ submitTime: new Date('2025-11-13T00:00:00.000Z') }),
			makeSubmission({ problem: { platform: 'Luogu', id: 'P1002', name: '过河卒', difficulty: 2, tags: [] } }),
			// 标签会进 prompt，因此必须进指纹
			makeSubmission({ problem: { platform: 'Luogu', id: 'P1001', name: 'A+B Problem', difficulty: 1, tags: ['greedy'] } }),
		]) {
			const next = await computeAnalysisFingerprint(baseInput({ submissions: [changed] }))
			expect(next).not.toBe(base)
		}
	})

	it('新增提交会改变指纹', async () => {
		const one = await computeAnalysisFingerprint(baseInput())
		const two = await computeAnalysisFingerprint(
			baseInput({ submissions: [makeSubmission(), makeSubmission({ submitId: 2 })] }),
		)

		expect(two).not.toBe(one)
	})

	it('模型、服务商、Base URL 变化会改变指纹', async () => {
		const base = await computeAnalysisFingerprint(baseInput())

		for (const changed of [
			{ ...config, model: 'deepseek-reasoner' },
			{ ...config, providerId: 'zhipu', model: 'glm-4-flash' },
			{ ...config, baseUrl: 'https://proxy.example.com' },
		]) {
			const next = await computeAnalysisFingerprint(baseInput({ config: changed }))
			expect(next).not.toBe(base)
		}
	})

	it('思考档位、输出上限档位与注入预算档位变化会改变指纹', async () => {
		const base = await computeAnalysisFingerprint(baseInput())

		for (const changed of [
			{ ...config, reasoningEffort: 'high' },
			{ ...config, maxTokensTier: 'balanced' as const },
			{ ...config, contextBudgetTier: 'full' as const },
		]) {
			const next = await computeAnalysisFingerprint(baseInput({ config: changed }))
			expect(next).not.toBe(base)
		}
	})

	it('仅更换 API Key 不影响指纹', async () => {
		const first = await computeAnalysisFingerprint(baseInput())
		const second = await computeAnalysisFingerprint(
			baseInput({ config: { ...config, apiKey: 'sk-another-key' } }),
		)

		expect(second).toBe(first)
	})

	it('知识库版本不同则指纹不同', async () => {
		const current = await computeAnalysisFingerprint(baseInput())
		const staleKb = await computeAnalysisFingerprint(
			baseInput({ kbVersion: '0000000000000000' }),
		)

		expect(current).not.toBe(staleKb)
	})
})

describe('画像与上一轮结果进指纹', () => {
	it('从无画像到有画像会改变指纹', async () => {
		const without = await computeAnalysisFingerprint(baseInput())
		const withProfile = await computeAnalysisFingerprint(baseInput({ profile: makeProfile() }))

		expect(withProfile).not.toBe(without)
	})

	it('画像字段变化会改变指纹', async () => {
		const base = await computeAnalysisFingerprint(baseInput({ profile: makeProfile() }))

		for (const changed of [
			makeProfile({ displayName: '另一个人' }),
			makeProfile({ level: 'xcpc' }),
			makeProfile({ goal: 'xcpc' }),
			makeProfile({ focus: '数论' }),
			makeProfile({ shortTermGoal: '三个月内打到蓝名' }),
			makeProfile({ longTermGoal: 'XCPC 银牌' }),
			makeProfile({ weeklyProblems: 80 }),
			makeProfile({ notes: '周末每天两小时' }),
		]) {
			const next = await computeAnalysisFingerprint(baseInput({ profile: changed }))
			expect(next).not.toBe(base)
		}
	})

	it('每周题量从 null 变成数字会改变指纹', async () => {
		const unset = await computeAnalysisFingerprint(
			baseInput({ profile: makeProfile({ weeklyProblems: null }) }),
		)
		const set = await computeAnalysisFingerprint(baseInput({ profile: makeProfile() }))

		expect(set).not.toBe(unset)
	})

	it('仅重新保存画像（updatedAt 变化）不影响指纹', async () => {
		const base = await computeAnalysisFingerprint(baseInput({ profile: makeProfile() }))
		const resaved = await computeAnalysisFingerprint(
			baseInput({ profile: makeProfile({ updatedAt: new Date('2026-01-01T00:00:00.000Z') }) }),
		)

		expect(resaved).toBe(base)
	})

	it('仅空白差异不影响指纹：渲染时两者都会被 trim 成同一个值', async () => {
		const base = await computeAnalysisFingerprint(baseInput({ profile: makeProfile() }))
		const padded = await computeAnalysisFingerprint(
			baseInput({ profile: makeProfile({ displayName: '  猫娘  ', notes: '' }) }),
		)

		expect(padded).not.toBe(base)

		const trimmed = await computeAnalysisFingerprint(
			baseInput({ profile: makeProfile({ displayName: '猫娘', notes: '   ' }) }),
		)
		const blank = await computeAnalysisFingerprint(
			baseInput({ profile: makeProfile({ displayName: '猫娘', notes: '' }) }),
		)

		expect(trimmed).toBe(blank)
	})

	it('上一轮结果出现或变化会改变指纹', async () => {
		const without = await computeAnalysisFingerprint(baseInput())
		const withPrevious = await computeAnalysisFingerprint(
			baseInput({ previousResult }),
		)
		const changed = await computeAnalysisFingerprint(
			baseInput({
				previousResult: {
					...previousResult,
					summary: '换了内容的上一轮总结',
				},
			}),
		)

		expect(withPrevious).not.toBe(without)
		expect(changed).not.toBe(withPrevious)
	})

	it('上一轮结果的 followUp 变化也会改变指纹', async () => {
		const withoutFollowUp = await computeAnalysisFingerprint(baseInput({ previousResult }))
		const withFollowUp = await computeAnalysisFingerprint(
			baseInput({
				previousResult: {
					...previousResult,
					followUp: [
						{ suggestionRef: '上一轮建议', status: 'done', comments: '已完成' },
					],
				},
			}),
		)

		expect(withFollowUp).not.toBe(withoutFollowUp)
	})
})

describe('buildFingerprintPayload', () => {
	it('带上当前 prompt 版本', () => {
		const payload = buildFingerprintPayload(baseInput())
		const parsed = JSON.parse(payload) as { promptVersion: number }

		expect(parsed.promptVersion).toBe(PROMPT_VERSION)
	})

	it('带上当前知识库版本，且与内置 KB_VERSION 一致', () => {
		const payload = buildFingerprintPayload(baseInput())
		const parsed = JSON.parse(payload) as { kbVersion: string }

		expect(parsed.kbVersion).toBe(KB_VERSION)
		expect(parsed.kbVersion).toMatch(/^[0-9a-f]{16}$/)
	})

	it('按平台与提交 ID 排序输出', () => {
		const payload = buildFingerprintPayload(
			baseInput({
				submissions: [
					makeSubmission({ submitId: 9 }),
					makeSubmission({ submitId: 2 }),
				],
			}),
		)
		const parsed = JSON.parse(payload) as { submissions: { submitId: number }[] }

		expect(parsed.submissions.map((item) => item.submitId)).toStrictEqual([2, 9])
	})

	it('执行特征进载荷：重新同步补回 metrics 后指纹必须变化', async () => {
		const without = makeSubmission({ metrics: EMPTY_SUBMISSION_METRICS })
		const withMetrics = makeSubmission({
			metrics: { language: 'C++20', timeMs: 18, memoryKb: 4456, codeLength: 1796 },
		})

		const before = await computeAnalysisFingerprint(baseInput({ submissions: [without] }))
		const after = await computeAnalysisFingerprint(baseInput({ submissions: [withMetrics] }))

		expect(before).not.toBe(after)
	})

	it('执行特征按原样入载荷，四个字段齐全', () => {
		const payload = buildFingerprintPayload(
			baseInput({
				submissions: [
					makeSubmission({
						metrics: { language: 'C++20', timeMs: 18, memoryKb: 4456, codeLength: 1796 },
					}),
				],
			}),
		)
		const parsed = JSON.parse(payload) as {
			submissions: { metrics: Record<string, unknown> }[]
		}

		expect(parsed.submissions[0].metrics).toStrictEqual({
			language: 'C++20',
			timeMs: 18,
			memoryKb: 4456,
			codeLength: 1796,
		})
	})

	it('画像按 trim 后的内容入载荷，不含 updatedAt', () => {
		const payload = buildFingerprintPayload(
			baseInput({ profile: makeProfile({ displayName: '  猫娘  ' }) }),
		)
		const parsed = JSON.parse(payload) as {
			profile: Record<string, unknown> | null
		}

		expect(parsed.profile).toStrictEqual({
			displayName: '猫娘',
			level: 'competitive',
			goal: 'unspecified',
			focus: '图论与数据结构',
			shortTermGoal: '两周内过完线段树专题',
			longTermGoal: 'Codeforces 橙名',
			weeklyProblems: 40,
			notes: '每晚只有一小时',
		})
		expect(parsed.profile).not.toHaveProperty('updatedAt')
	})

	it('已给建议台账变化会改变指纹：多一轮历史就多一条「别重复」的约束', async () => {
		const without = await computeAnalysisFingerprint(baseInput())
		const withLedger = await computeAnalysisFingerprint(
			baseInput({
				adviceLedger: [
					{
						title: '先把线段树 2 的懒标记写对',
						category: '巩固旧知识点',
						firstGivenDate: '2025-11-01',
						lastGivenDate: '2025-11-20',
						timesGiven: 2,
						lastStatus: 'not-done',
					},
				],
			}),
		)

		expect(withLedger).not.toBe(without)
	})

	it('未填写画像与未提供上一轮结果时以 null 入载荷', () => {
		const parsed = JSON.parse(buildFingerprintPayload(baseInput())) as {
			profile: unknown
			previousResult: unknown
		}

		expect(parsed.profile).toBeNull()
		expect(parsed.previousResult).toBeNull()
	})
})

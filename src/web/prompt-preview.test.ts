import { describe, expect, it } from 'vitest'
import { redactSubmissions } from '../analysis/anonymize'
import { buildConsultMessages } from '../analysis/consult-prompt'
import { buildAnalysisMessages } from '../analysis/prompt'
import { computeStats } from '../domain/stats'
import type { Submission } from '../domain/submission'
import { EMPTY_SUBMISSION_METRICS } from '../domain/submission'
import { knowledgeBase } from '../kb'
import { foldSubmissionsBlock, readRecordBounds } from './prompt-preview'

function makeSubmission(overrides: Partial<Submission> = {}): Submission {
	return {
		platform: 'Luogu',
		submitId: 1,
		submitTime: new Date('2025-11-01T08:00:00.000Z'),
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

const submissions: Submission[] = [
	makeSubmission({ submitId: 1, submitTime: new Date('2025-11-01T08:00:00.000Z') }),
	makeSubmission({
		submitId: 2,
		submitTime: new Date('2025-11-30T20:00:00.000Z'),
		submitStatus: 'WA',
	}),
]

function buildUserContent(records: Submission[]): string {
	const { messages } = buildAnalysisMessages({
		submissions: records,
		stats: computeStats(records),
		profile: null,
		kb: knowledgeBase,
	})

	return messages.find((message) => message.role === 'user')?.content ?? ''
}

describe('foldSubmissionsBlock', () => {
	it('把真实组装结果里的提交记录块折叠成摘要，并保留前后文', () => {
		const content = buildUserContent(submissions)
		const folded = foldSubmissionsBlock(content)

		expect(folded.summary).not.toBeNull()
		expect(folded.before).toContain('## 最近提交记录（2 条 / 共 2 条）')
		expect(folded.after).toContain('请只输出符合要求的 JSON')

		const summary = folded.summary ?? ''

		expect(summary).toContain('"recordCount": 2')
		expect(summary).toContain('2025-11-01T08:00:00.000Z')
		expect(summary).toContain('2025-11-30T20:00:00.000Z')
		// 字符数取自真实 JSON 块，而不是重算一遍；正文是脱敏后的形态
		expect(summary).toContain(
			`"contentChars": ${JSON.stringify(redactSubmissions(submissions)).length}`,
		)
	})

	it('折叠后不再出现提交记录正文', () => {
		const content = buildUserContent(submissions)
		const folded = foldSubmissionsBlock(content)
		const rendered = `${folded.before}${folded.summary ?? ''}${folded.after}`

		expect(rendered).not.toContain('"submitStatus"')
		expect(rendered).not.toContain('A+B Problem')
		expect(rendered.length).toBeLessThan(content.length)
	})

	it('伪 ID 随正文一起被折叠，不会残留在渲染结果里', () => {
		const content = buildUserContent(submissions)
		const folded = foldSubmissionsBlock(content)
		const rendered = `${folded.before}${folded.summary ?? ''}${folded.after}`

		for (const record of redactSubmissions(submissions)) {
			expect(rendered).not.toContain(record.pseudonym)
		}
	})

	it('零提交也能折叠，并给出无记录占位', () => {
		const folded = foldSubmissionsBlock(buildUserContent([]))

		expect(folded.summary).not.toBeNull()
		expect(folded.summary ?? '').toContain('"recordCount": 0')
		expect(folded.summary ?? '').toContain('（无记录）')
	})

	it('咨询模式的「最近提交记录」标题同样能被折叠', () => {
		const { messages } = buildConsultMessages({
			query: '最近在练什么',
			submissions,
			stats: computeStats(submissions),
			profile: null,
			kb: knowledgeBase,
		})
		const content = messages[messages.length - 1].content
		const folded = foldSubmissionsBlock(content)

		expect(folded.summary).not.toBeNull()
		expect(folded.before).toContain('## 最近提交记录（2 条 / 共 2 条）')
		expect(folded.summary ?? '').toContain('"recordCount": 2')
		expect(`${folded.before}${folded.summary ?? ''}${folded.after}`).not.toContain('A+B Problem')
	})

	it('没有提交记录小节时原样返回，不伪造摘要', () => {
		const content = '## 统计数据\n```json\n{}\n```\n'

		expect(foldSubmissionsBlock(content)).toStrictEqual({
			before: content,
			after: '',
			summary: null,
		})
	})
})

describe('readRecordBounds', () => {
	it('非数组或非法 JSON 返回 null', () => {
		expect(readRecordBounds('不是 JSON')).toBeNull()
		expect(readRecordBounds('{"total":0}')).toBeNull()
	})

	it('忽略缺少 submitTime 的记录，但计入条数', () => {
		const bounds = readRecordBounds(
			JSON.stringify([
				{ submitTime: '2025-11-05T00:00:00.000Z' },
				{ submitId: 7 },
				{ submitTime: 'not-a-date' },
				{ submitTime: '2025-11-01T00:00:00.000Z' },
			]),
		)

		expect(bounds).toStrictEqual({
			count: 4,
			earliest: '2025-11-01T00:00:00.000Z',
			latest: '2025-11-05T00:00:00.000Z',
		})
	})
})

/**
 * Prompt 检查器的渲染层折叠。
 *
 * 组装结果里的「全量提交记录」是一大段单行 JSON，上千条记录直接渲染会把页面卡死。
 * 这里只做**字符串切片**：不改动 `buildAnalysisMessages` 的输出，摘要字段也全部
 * 从切出来的真实原文里统计，因此展示的数据一定与真实 prompt 一致。
 *
 * 纯函数、零 I/O，便于直接对真实组装结果写测试。
 */

/**
 * 组装结果里提交记录小节的标题行，用于定位待折叠的 JSON 块。
 *
 * 两种模式各有一种标题：体检是「全量提交记录（n 条）」，
 * 咨询是「最近提交记录（注入条数 / 共 n 条）」。两者的正文都是同一种脱敏 JSON，
 * 因此折叠逻辑共用，标题正则要同时覆盖。
 */
const SUBMISSIONS_HEADING = /^## (?:全量|最近)提交记录（[^）]*）$/m
const JSON_FENCE_OPEN = '```json'
const JSON_FENCE_CLOSE = '\n```'

export type FoldedContent = {
	/** JSON 块之前的内容（含小节标题） */
	before: string
	/** JSON 块之后的内容（原收尾围栏之后的部分） */
	after: string
	/** 替换原 JSON 块的摘要；null 表示无法折叠，此时应原样展示 `before` */
	summary: string | null
}

export type RecordBounds = {
	count: number
	earliest: string | null
	latest: string | null
}

/**
 * 从真实 JSON 文本统计摘要字段。
 * 解析失败或结构不符时返回 null，调用方退回展示全文——宁可变长，也不展示假数据。
 */
export function readRecordBounds(rawJson: string): RecordBounds | null {
	let parsed: unknown

	try {
		parsed = JSON.parse(rawJson)
	} catch {
		return null
	}

	if (!Array.isArray(parsed)) {
		return null
	}

	const records: unknown[] = parsed
	let earliest: { time: number; text: string } | null = null
	let latest: { time: number; text: string } | null = null

	for (const record of records) {
		if (typeof record !== 'object' || record === null) {
			continue
		}

		const raw = (record as Record<string, unknown>).submitTime

		if (typeof raw !== 'string') {
			continue
		}

		const time = Date.parse(raw)

		if (Number.isNaN(time)) {
			continue
		}

		if (earliest === null || time < earliest.time) {
			earliest = { time, text: raw }
		}

		if (latest === null || time > latest.time) {
			latest = { time, text: raw }
		}
	}

	return {
		count: records.length,
		earliest: earliest === null ? null : earliest.text,
		latest: latest === null ? null : latest.text,
	}
}

/**
 * 把「## 全量提交记录」下的 JSON 块换成摘要块（同为 ```json 围栏，可直接渲染）。
 *
 * 找不到小节或块结构不符时返回 `summary: null`，由调用方决定退回全文。
 */
export function foldSubmissionsBlock(content: string): FoldedContent {
	const heading = SUBMISSIONS_HEADING.exec(content)

	if (heading === null) {
		return { before: content, after: '', summary: null }
	}

	const fenceStart = content.indexOf(JSON_FENCE_OPEN, heading.index)
	const bodyStart = fenceStart === -1 ? -1 : content.indexOf('\n', fenceStart)
	const fenceEnd = bodyStart === -1 ? -1 : content.indexOf(JSON_FENCE_CLOSE, bodyStart)

	if (fenceStart === -1 || bodyStart === -1 || fenceEnd === -1) {
		return { before: content, after: '', summary: null }
	}

	const rawJson = content.slice(bodyStart, fenceEnd).trim()
	const bounds = readRecordBounds(rawJson)

	if (bounds === null) {
		return { before: content, after: '', summary: null }
	}

	const summary = [
		JSON_FENCE_OPEN,
		JSON.stringify(
			{
				说明: '提交记录正文已在渲染层折叠；以下字段取自上面这行组装结果里的真实 JSON 块',
				recordCount: bounds.count,
				earliestSubmitTime: bounds.earliest ?? '（无记录）',
				latestSubmitTime: bounds.latest ?? '（无记录）',
				contentChars: rawJson.length,
			},
			null,
			2,
		),
		'```',
	].join('\n')

	return {
		before: content.slice(0, fenceStart),
		after: content.slice(fenceEnd + JSON_FENCE_CLOSE.length),
		summary,
	}
}

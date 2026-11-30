import { parseAnalysisResult } from '../analysis/parse'
import type { AnalysisResult, FollowUp, Suggestion } from '../domain/analysis'
import type { Problem } from '../domain/problem'
import type { ProblemList } from '../domain/problem-list'
import type { UserProfile } from '../domain/profile'
import type { Submission } from '../domain/submission'
import { parseProblemRecord, parseSubmissionRecord } from '../platforms/bundle'
import {
	isInteger,
	isObject,
	isValidDateString,
	type UnknownRecord,
} from '../platforms/guards'

/**
 * 用户级备份包（本机全部用户数据）的交换格式。
 *
 * 与 `platforms/bundle.ts` 的扩展信封不同：那是「一包一平台」的采集产物，
 * 这里是一台设备上的**全部**数据，提交记录跨平台混合，且额外带上
 * 分析历史、题单与画像。
 *
 * 两条硬约束：
 * 1. **API Key 绝不进包**。AI 配置存在 localStorage / sessionStorage 的密文里，
 *    本模块根本不读取它；同时序列化采用逐字段白名单，任何未被显式声明的
 *    字段（包括将来误加进 `AIConfig` 或日志记录里的字段）都不会被写出。
 *    新增字段时必须同步改下面 `toExport*` 函数，这是刻意留的摩擦点。
 * 2. **导入一律走收窄管线**：提交记录复用 `parseSubmissionRecord`，
 *    分析结果复用 `parseAnalysisResult`，题单里的题目复用 `parseProblemRecord`。
 *    它们返回全新对象，非法输入直接抛错，不会把原始 JSON 带进数据库。
 */

export const BACKUP_SCHEMA_VERSION = 1

/** 备份包的领域形态：日期仍是 Date，序列化时才转成 ISO 字符串 */
export type BackupPayload = {
	/** 从未设置过画像时为 null */
	profile: UserProfile | null
	submissions: Submission[]
	analysisHistory: AnalysisResult[]
	lists: ProblemList[]
}

/*
 * 落盘形态（schemaVersion = 1）：
 *
 * {
 *   "schemaVersion": 1,
 *   "exportedAt": "2026-12-01T00:19:31.000Z",
 *   "profile": { "displayName": "", "goal": "", "notes": "", "updatedAt": "…" } | null,
 *   "submissions": [ { platform, submitId, submitTime, submitStatus,
 *                      submitScore, submitContest, problem } ],
 *   "analysisHistory": [ { summary, suggestions, masteryProfile?, followUp? } ],
 *   "lists": [ { id, name, problems, createdAt, updatedAt } ]
 * }
 *
 * 包里**没有** AI 配置（API Key）、也没有平台账号绑定：
 * 前者是密钥，后者是可随时重新校验的公开标识。
 */

// ---------------------------------------------------------------------------
// 序列化（白名单）
// ---------------------------------------------------------------------------

function toExportProblem(problem: Problem): Record<string, unknown> {
	return {
		platform: problem.platform,
		id: problem.id,
		name: problem.name,
		difficulty: problem.difficulty,
	}
}

function toExportSubmission(submission: Submission): Record<string, unknown> {
	return {
		platform: submission.platform,
		submitId: submission.submitId,
		submitTime: submission.submitTime.toISOString(),
		submitStatus: submission.submitStatus,
		submitScore: submission.submitScore,
		submitContest: submission.submitContest,
		problem: toExportProblem(submission.problem),
	}
}

function toExportSuggestion(suggestion: Suggestion): Record<string, unknown> {
	const payload: Record<string, unknown> = {
		category: suggestion.category,
		title: suggestion.title,
		relatedProblems: suggestion.relatedProblems.map(toExportProblem),
		basis: suggestion.basis,
	}

	if (suggestion.detail !== undefined) {
		payload.detail = suggestion.detail
	}

	return payload
}

function toExportFollowUp(followUp: FollowUp): Record<string, unknown> {
	return {
		suggestionRef: followUp.suggestionRef,
		status: followUp.status,
		comments: followUp.comments,
	}
}

/**
 * 分析结果的导出形态。导出与「历史去重」共用它，
 * 因此结果比较不受对象键顺序影响。
 */
export function toExportAnalysisResult(
	result: AnalysisResult,
): Record<string, unknown> {
	const payload: Record<string, unknown> = {
		summary: result.summary,
		suggestions: result.suggestions.map(toExportSuggestion),
	}

	if (result.masteryProfile !== undefined) {
		payload.masteryProfile = result.masteryProfile
	}

	if (result.followUp !== undefined) {
		payload.followUp = result.followUp.map(toExportFollowUp)
	}

	return payload
}

function toExportProfile(profile: UserProfile): Record<string, unknown> {
	return {
		displayName: profile.displayName,
		goal: profile.goal,
		notes: profile.notes,
		updatedAt: profile.updatedAt.toISOString(),
	}
}

function toExportList(list: ProblemList): Record<string, unknown> {
	return {
		id: list.id,
		name: list.name,
		problems: list.problems.map(toExportProblem),
		createdAt: list.createdAt.toISOString(),
		updatedAt: list.updatedAt.toISOString(),
	}
}

/** 序列化为可下载的 JSON 文本；`exportedAt` 由调用方注入以便测试 */
export function serializeBackup(
	payload: BackupPayload,
	exportedAt: Date = new Date(),
): string {
	const envelope = {
		schemaVersion: BACKUP_SCHEMA_VERSION,
		exportedAt: exportedAt.toISOString(),
		profile: payload.profile === null ? null : toExportProfile(payload.profile),
		submissions: payload.submissions.map(toExportSubmission),
		analysisHistory: payload.analysisHistory.map(toExportAnalysisResult),
		lists: payload.lists.map(toExportList),
	}

	return JSON.stringify(envelope, null, 2)
}

export function createBackupFilename(exportedAt: Date = new Date()): string {
	const timestamp = exportedAt.toISOString().replace(/[:.]/g, '-')

	return `ai-coach-backup-${timestamp}.json`
}

// ---------------------------------------------------------------------------
// 解析（收窄）
// ---------------------------------------------------------------------------

function readArray(value: unknown, path: string): unknown[] {
	if (!Array.isArray(value)) {
		throw new Error(`备份文件的 ${path} 必须是数组`)
	}

	return value
}

function readText(
	record: UnknownRecord,
	key: string,
	path: string,
	allowEmpty = true,
): string {
	const value = record[key]

	if (typeof value !== 'string' || (!allowEmpty && value.length === 0)) {
		throw new Error(`备份文件的 ${path} 必须是${allowEmpty ? '' : '非空'}字符串`)
	}

	return value
}

function readDate(record: UnknownRecord, key: string, path: string): Date {
	const value = record[key]

	if (!isValidDateString(value)) {
		throw new Error(`备份文件的 ${path} 必须是带时区的 ISO 时间字符串`)
	}

	return new Date(value)
}

function parseProfile(input: unknown): UserProfile | null {
	if (input === null) {
		return null
	}

	if (!isObject(input)) {
		throw new Error('备份文件的 profile 必须是对象或 null')
	}

	return {
		displayName: readText(input, 'displayName', 'profile.displayName'),
		goal: readText(input, 'goal', 'profile.goal'),
		notes: readText(input, 'notes', 'profile.notes'),
		updatedAt: readDate(input, 'updatedAt', 'profile.updatedAt'),
	}
}

function parseList(input: unknown, index: number): ProblemList {
	const path = `lists[${index}]`

	if (!isObject(input)) {
		throw new Error(`备份文件的 ${path} 必须是对象`)
	}

	const problems = readArray(input.problems, `${path}.problems`).map(
		(problem, problemIndex) =>
			parseProblemRecord(problem, `${path}.problems[${problemIndex}]`),
	)

	return {
		id: readText(input, 'id', `${path}.id`, false),
		name: readText(input, 'name', `${path}.name`, false),
		problems,
		createdAt: readDate(input, 'createdAt', `${path}.createdAt`),
		updatedAt: readDate(input, 'updatedAt', `${path}.updatedAt`),
	}
}

function parseLists(input: unknown): ProblemList[] {
	const lists = readArray(input, 'lists').map(parseList)
	const seenIds = new Set<string>()

	for (const list of lists) {
		// 主键冲突会让 bulkPut 静默合并，宁可整包拒绝
		if (seenIds.has(list.id)) {
			throw new Error(`备份文件的 lists 中存在重复的 id：${list.id}`)
		}

		seenIds.add(list.id)
	}

	return lists
}

function parseSubmissions(input: unknown): Submission[] {
	return readArray(input, 'submissions').map((record, index) =>
		parseSubmissionRecord(record, `submissions[${index}]`),
	)
}

function parseAnalysisHistory(input: unknown): AnalysisResult[] {
	return readArray(input, 'analysisHistory').map((record, index) => {
		try {
			return parseAnalysisResult(record)
		} catch (error) {
			const reason = error instanceof Error ? error.message : '未知错误'

			throw new Error(
				`备份文件的 analysisHistory[${index}] 无法解析：${reason}`,
				{ cause: error },
			)
		}
	})
}

export function parseBackup(input: unknown): BackupPayload {
	if (!isObject(input)) {
		throw new Error('备份文件必须是对象')
	}

	if (!isInteger(input.schemaVersion)) {
		throw new Error('备份文件的 schemaVersion 必须是整数')
	}

	if (input.schemaVersion !== BACKUP_SCHEMA_VERSION) {
		throw new Error(
			`不支持的备份格式版本 ${String(input.schemaVersion)}（当前仅支持 ${String(BACKUP_SCHEMA_VERSION)}）`,
		)
	}

	if (!isValidDateString(input.exportedAt)) {
		throw new Error('备份文件的 exportedAt 必须是带时区的 ISO 时间字符串')
	}

	return {
		profile: parseProfile(input.profile),
		submissions: parseSubmissions(input.submissions),
		analysisHistory: parseAnalysisHistory(input.analysisHistory),
		lists: parseLists(input.lists),
	}
}

export function parseBackupJson(text: string): BackupPayload {
	let input: unknown

	try {
		input = JSON.parse(text) as unknown
	} catch {
		throw new Error('备份文件不是有效的 JSON')
	}

	return parseBackup(input)
}

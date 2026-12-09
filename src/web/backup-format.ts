import { parseConsultResultStructure } from '../analysis/consult-parse'
import { parseAnalysisResultStructure } from '../analysis/parse'
import type {
	AnalysisProblemRef,
	AnalysisResult,
	FollowUp,
	Suggestion,
} from '../domain/analysis'
import type { ConsultRejection, ConsultResult } from '../domain/consult'
import type { Problem } from '../domain/problem'
import type { ProblemList } from '../domain/problem-list'
import {
	isProfileGoal,
	isProfileLevel,
	PROFILE_GOALS,
	PROFILE_LEVELS,
	type UserProfile,
} from '../domain/profile'
import type { Submission } from '../domain/submission'
import { parseProblemRecord, parseSubmissionRecord } from '../platforms/bundle'
import {
	isInteger,
	isNonNegativeInteger,
	isObject,
	isValidDateString,
	type UnknownRecord,
} from '../platforms/guards'

/**
 * 用户级备份包（本机全部用户数据）的交换格式。
 *
 * 与 `platforms/bundle.ts` 的扩展信封不同：那是「一包一平台」的采集产物，
 * 这里是一台设备上的**全部**数据，提交记录跨平台混合，且额外带上
 * 分析历史、咨询记录、题单与画像。
 *
 * 两条硬约束：
 * 1. **API Key 绝不进包**。AI 配置存在 localStorage / sessionStorage 的密文里，
 *    本模块根本不读取它；同时序列化采用逐字段白名单，任何未被显式声明的
 *    字段（包括将来误加进 `AIConfig` 或日志记录里的字段）都不会被写出。
 *    新增字段时必须同步改下面 `toExport*` 函数，这是刻意留的摩擦点。
 * 2. **导入一律走收窄管线**：提交记录复用 `parseSubmissionRecord`，
 *    分析结果复用 `parseAnalysisResultStructure`，题单里的题目复用 `parseProblemRecord`，
 *    咨询结果复用 `parseConsultResultStructure`。它们返回全新对象，
 *    非法输入直接抛错，不会把原始 JSON 带进数据库。
 *
 * 判据：**凡是 `clearLocalData` 会清空的表，都必须在包里**。备份与清除不对称
 * 会让「清除全部本地数据」变成不可逆的数据丢失入口——v1 漏掉咨询记录正是如此。
 */

export const BACKUP_SCHEMA_VERSION = 4

/** 备份包里的咨询记录：与 `ConsultLogEntry` 同形，只是不带自增主键 */
export type BackupConsultTurn = {
	createdAt: Date
	/** 会话 id 必须原样保留：多轮追问的分组与追问能力都依赖它 */
	sessionId: string
	question: string
	result: ConsultResult
	rejected: ConsultRejection[]
	inputSummary: string
}

/** 备份包的领域形态：日期仍是 Date，序列化时才转成 ISO 字符串 */
export type BackupPayload = {
	/** 从未设置过画像时为 null */
	profile: UserProfile | null
	submissions: Submission[]
	analysisHistory: AnalysisResult[]
	/** 咨询记录，按时间升序 */
	consultHistory: BackupConsultTurn[]
	lists: ProblemList[]
}

/*
 * 落盘形态（schemaVersion = 4）：
 *
 * {
 *   "schemaVersion": 4,
 *   "exportedAt": "2026-12-01T00:19:31.000Z",
 *   "profile": { "displayName": "", "level": "unspecified", "goal": "unspecified",
 *                "focus": "", "shortTermGoal": "", "longTermGoal": "",
 *                "weeklyProblems": null, "notes": "", "updatedAt": "…" } | null,
 *   "submissions": [ { platform, submitId, submitTime, submitStatus,
 *                      submitScore, submitContest, problem,
 *                      metrics: { language, timeMs, memoryKb, codeLength } } ],
 *   "analysisHistory": [ { summary, suggestions: [ { category, title, detail?,
 *                         relatedProblems: [ { platform, id, name, difficulty,
 *                         source, reason } ], basis } ], followUp? } ],
 *   "consultHistory": [ { createdAt, sessionId, question,
 *                         result: { reply, problems, kbRefs, gaps },
 *                         rejected, inputSummary } ],
 *   "lists": [ { id, name, problems, createdAt, updatedAt } ]
 * }
 *
 * v4 相对 v3 的变化：画像新增结构化训练目标 `goal`（决定平台广度与是否建议打比赛）。
 * 缺字段会让 prompt 渲染出 `undefined`，因此 v3 的包不再接受。
 *
 * **提交记录新增 `metrics`（语言 / 耗时 / 内存 / 代码长度）不升版本**：导入侧把
 * 缺失的 `metrics` 归一为四个 `null`，语义上等同于「该来源不提供」，
 * 与 `problem.tags` 的处理口径一致。因此 v4 的旧包仍可导入，只是这四项统计为空。
 *
 * v3 相对 v2 的变化：分析结果删掉自由文本 `masteryProfile`，`relatedProblems`
 * 由「裸题目」改为带 `source` 与 `reason` 的引用。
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
		tags: problem.tags,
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
		metrics: { ...submission.metrics },
	}
}

function toExportProblemRef(reference: AnalysisProblemRef): Record<string, unknown> {
	return {
		platform: reference.platform,
		id: reference.id,
		name: reference.name,
		difficulty: reference.difficulty,
		source: reference.source,
		reason: reference.reason,
	}
}

function toExportSuggestion(suggestion: Suggestion): Record<string, unknown> {
	const payload: Record<string, unknown> = {
		category: suggestion.category,
		title: suggestion.title,
		relatedProblems: suggestion.relatedProblems.map(toExportProblemRef),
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

	if (result.followUp !== undefined) {
		payload.followUp = result.followUp.map(toExportFollowUp)
	}

	return payload
}

function toExportProfile(profile: UserProfile): Record<string, unknown> {
	return {
		displayName: profile.displayName,
		level: profile.level,
		goal: profile.goal,
		focus: profile.focus,
		shortTermGoal: profile.shortTermGoal,
		longTermGoal: profile.longTermGoal,
		weeklyProblems: profile.weeklyProblems,
		notes: profile.notes,
		updatedAt: profile.updatedAt.toISOString(),
	}
}

function toExportConsultProblem(
	problem: ConsultResult['problems'][number],
): Record<string, unknown> {
	return {
		platform: problem.platform,
		id: problem.id,
		name: problem.name,
		difficulty: problem.difficulty,
		source: problem.source,
		reason: problem.reason,
	}
}

function toExportConsultKbRef(
	ref: ConsultResult['kbRefs'][number],
): Record<string, unknown> {
	return { id: ref.id, kind: ref.kind, note: ref.note }
}

function toExportConsultGap(gap: ConsultResult['gaps'][number]): Record<string, unknown> {
	return { topic: gap.topic, reason: gap.reason }
}

function toExportRejection(rejection: ConsultRejection): Record<string, unknown> {
	return { kind: rejection.kind, key: rejection.key, reason: rejection.reason }
}

/**
 * 咨询记录的导出形态。
 *
 * 导出与「导入去重」共用它（见 `backup-store.ts` 的 `consultTurnKey`），
 * 因此键顺序固定、只含白名单字段，比较结果不受对象键顺序影响。
 */
export function toExportConsultTurn(
	turn: BackupConsultTurn,
): Record<string, unknown> {
	return {
		createdAt: turn.createdAt.toISOString(),
		sessionId: turn.sessionId,
		question: turn.question,
		result: {
			reply: turn.result.reply,
			problems: turn.result.problems.map(toExportConsultProblem),
			kbRefs: turn.result.kbRefs.map(toExportConsultKbRef),
			gaps: turn.result.gaps.map(toExportConsultGap),
		},
		rejected: turn.rejected.map(toExportRejection),
		inputSummary: turn.inputSummary,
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
		consultHistory: payload.consultHistory.map(toExportConsultTurn),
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

	if (!isProfileLevel(input.level)) {
		throw new Error(
			`备份文件的 profile.level 必须是 ${PROFILE_LEVELS.join(' / ')} 之一`,
		)
	}

	if (!isProfileGoal(input.goal)) {
		throw new Error(
			`备份文件的 profile.goal 必须是 ${PROFILE_GOALS.join(' / ')} 之一`,
		)
	}

	// 题量是「每周可投入多少道」的计数，不是评分：负数与小数都没有意义
	if (!(input.weeklyProblems === null || isNonNegativeInteger(input.weeklyProblems))) {
		throw new Error('备份文件的 profile.weeklyProblems 必须是非负整数或 null')
	}

	return {
		displayName: readText(input, 'displayName', 'profile.displayName'),
		level: input.level,
		goal: input.goal,
		focus: readText(input, 'focus', 'profile.focus'),
		shortTermGoal: readText(input, 'shortTermGoal', 'profile.shortTermGoal'),
		longTermGoal: readText(input, 'longTermGoal', 'profile.longTermGoal'),
		weeklyProblems: input.weeklyProblems,
		notes: readText(input, 'notes', 'profile.notes'),
		updatedAt: readDate(input, 'updatedAt', 'profile.updatedAt'),
	}
}

function parseRejection(input: unknown, path: string): ConsultRejection {
	if (!isObject(input)) {
		throw new Error(`备份文件的 ${path} 必须是对象`)
	}

	if (input.kind !== 'problem' && input.kind !== 'kbRef') {
		throw new Error(`备份文件的 ${path}.kind 必须是 problem 或 kbRef`)
	}

	return {
		kind: input.kind,
		key: readText(input, 'key', `${path}.key`, false),
		reason: readText(input, 'reason', `${path}.reason`),
	}
}

function parseConsultTurn(input: unknown, index: number): BackupConsultTurn {
	const path = `consultHistory[${index}]`

	if (!isObject(input)) {
		throw new Error(`备份文件的 ${path} 必须是对象`)
	}

	let result: ConsultResult

	try {
		result = parseConsultResultStructure(input.result)
	} catch (error) {
		const reason = error instanceof Error ? error.message : '未知错误'

		throw new Error(`备份文件的 ${path}.result 无法解析：${reason}`, { cause: error })
	}

	return {
		createdAt: readDate(input, 'createdAt', `${path}.createdAt`),
		sessionId: readText(input, 'sessionId', `${path}.sessionId`, false),
		question: readText(input, 'question', `${path}.question`, false),
		result,
		rejected: readArray(input.rejected, `${path}.rejected`).map((item, itemIndex) =>
			parseRejection(item, `${path}.rejected[${itemIndex}]`),
		),
		inputSummary: readText(input, 'inputSummary', `${path}.inputSummary`),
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
			return parseAnalysisResultStructure(record)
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
		consultHistory: readArray(input.consultHistory, 'consultHistory').map(
			parseConsultTurn,
		),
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

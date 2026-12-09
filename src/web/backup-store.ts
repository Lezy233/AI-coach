import type { AnalysisResult } from '../domain/analysis'
import type { ProblemList } from '../domain/problem-list'
import type { UserProfile } from '../domain/profile'
import type { Submission } from '../domain/submission'
import {
	toExportAnalysisResult,
	toExportConsultTurn,
	type BackupConsultTurn,
	type BackupPayload,
} from './backup-format'
import { putSubmissions, readSubmissions } from './submission-store'
import {
	db,
	PROFILE_RECORD_ID,
	type AnalysisLogEntry,
	type ConsultLogEntry,
	type UserProfileRecord,
} from './storage/db'

/**
 * 备份包与本机 Dexie 之间的读写层。
 *
 * 本模块刻意**不接触** `ai-providers.ts`：AI 配置（含 API Key）只存在于
 * localStorage / sessionStorage，这里既不读也不写，导出物中不可能出现密钥。
 */

export type UpsertCount = {
	/** 原本不存在的条数 */
	added: number
	/** 命中已有主键而被覆盖的条数 */
	overwritten: number
}

export type BackupImportSummary = {
	submissions: UpsertCount
	analysisHistory: {
		added: number
		/** 与库中已有结果的正文完全相同、因而未重复写入的条数 */
		skipped: number
	}
	consultHistory: {
		added: number
		/** 与库中已有记录完全相同、因而未重复写入的条数 */
		skipped: number
	}
	lists: UpsertCount
	/** 包里 profile 为 null 时保留本地画像，不做删除 */
	profile: 'restored' | 'unchanged'
}

function toProfile(record: UserProfileRecord): UserProfile {
	return {
		displayName: record.displayName,
		level: record.level,
		goal: record.goal,
		focus: record.focus,
		shortTermGoal: record.shortTermGoal,
		longTermGoal: record.longTermGoal,
		weeklyProblems: record.weeklyProblems,
		notes: record.notes,
		updatedAt: record.updatedAt,
	}
}

function toConsultTurn(entry: ConsultLogEntry): BackupConsultTurn {
	return {
		createdAt: entry.createdAt,
		sessionId: entry.sessionId,
		question: entry.question,
		result: entry.result,
		rejected: entry.rejected,
		inputSummary: entry.inputSummary,
	}
}

/** 提交记录按时间升序，同一时刻再按平台与 id 兜底，保证导出结果稳定可比 */
function sortSubmissions(submissions: Submission[]): Submission[] {
	return [...submissions].sort((left, right) => {
		const byTime = left.submitTime.getTime() - right.submitTime.getTime()

		if (byTime !== 0) {
			return byTime
		}

		if (left.platform !== right.platform) {
			return left.platform.localeCompare(right.platform)
		}

		return left.submitId - right.submitId
	})
}

function sortLists(lists: ProblemList[]): ProblemList[] {
	return [...lists].sort((left, right) => {
		const byCreatedAt = left.createdAt.getTime() - right.createdAt.getTime()

		if (byCreatedAt !== 0) {
			return byCreatedAt
		}

		return left.id.localeCompare(right.id)
	})
}

/** 咨询记录按时间升序，同一时刻按会话 id 与问题兜底，保证导出结果稳定可比 */
function sortConsultTurns(turns: BackupConsultTurn[]): BackupConsultTurn[] {
	return [...turns].sort((left, right) => {
		const byTime = left.createdAt.getTime() - right.createdAt.getTime()

		if (byTime !== 0) {
			return byTime
		}

		if (left.sessionId !== right.sessionId) {
			return left.sessionId.localeCompare(right.sessionId)
		}

		return left.question.localeCompare(right.question)
	})
}

/** 汇总本机全部用户数据，供导出使用 */
export async function readBackupSource(): Promise<BackupPayload> {
	const [submissions, logs, consultLogs, profileRecord, lists] = await Promise.all([
		readSubmissions(),
		db.analysisLog.orderBy('createdAt').toArray(),
		db.consultLog.orderBy('createdAt').toArray(),
		db.profile.get(PROFILE_RECORD_ID),
		db.problemLists.toArray(),
	])

	return {
		profile: profileRecord === undefined ? null : toProfile(profileRecord),
		submissions: sortSubmissions(submissions),
		analysisHistory: logs.map((entry) => entry.result),
		consultHistory: sortConsultTurns(consultLogs.map(toConsultTurn)),
		lists: sortLists(lists),
	}
}

// ---------------------------------------------------------------------------
// 导入
// ---------------------------------------------------------------------------

/** 结果正文的规范化字符串，用作「同一份分析」的判等依据 */
function analysisResultKey(result: AnalysisResult): string {
	return JSON.stringify(toExportAnalysisResult(result))
}

/** FNV-1a 32 位，只用于生成可读的短指纹，不作为安全用途 */
function shortHash(text: string): string {
	let hash = 0x811c9dc5

	for (let index = 0; index < text.length; index += 1) {
		hash ^= text.charCodeAt(index)
		hash = Math.imul(hash, 0x01000193) >>> 0
	}

	return hash.toString(16).padStart(8, '0')
}

/**
 * 追加分析历史。
 *
 * 备份包只带 `AnalysisResult`（不含原始 createdAt / 指纹），因此：
 * - 按正文去重，重复导入同一个包不会堆出重复记录；
 * - 按包内顺序重新分配递增时间（接在库里最后一条之后），
 *   保证「最新一条仍是最后一条」这一界面假设成立；
 * - inputHash 加 `imported:` 前缀，永远不会等于真实指纹，
 *   避免导入的历史把「输入未变化、跳过调用」逻辑带偏。
 */
async function appendAnalysisHistory(
	results: AnalysisResult[],
	now: Date,
): Promise<BackupImportSummary['analysisHistory']> {
	const existing = await db.analysisLog.toArray()
	const seenKeys = new Set(
		existing.map((entry) => analysisResultKey(entry.result)),
	)
	const latestCreatedAt = existing.reduce(
		(max, entry) => Math.max(max, entry.createdAt.getTime()),
		0,
	)
	const base = Math.max(now.getTime(), latestCreatedAt + 1)
	const entries: AnalysisLogEntry[] = []
	let skipped = 0

	for (const result of results) {
		const key = analysisResultKey(result)

		if (seenKeys.has(key)) {
			skipped += 1
			continue
		}

		seenKeys.add(key)
		entries.push({
			createdAt: new Date(base + entries.length),
			result,
			inputSummary: '从备份包导入',
			inputHash: `imported:${shortHash(key)}`,
		})
	}

	if (entries.length > 0) {
		await db.analysisLog.bulkAdd(entries)
	}

	return { added: entries.length, skipped }
}

/** 咨询记录的规范化字符串，用作「同一条咨询」的判等依据 */
function consultTurnKey(turn: BackupConsultTurn): string {
	return JSON.stringify(toExportConsultTurn(turn))
}

/**
 * 追加咨询记录。
 *
 * 与分析历史不同，这里**保留原始 `createdAt` 与 `sessionId`**：会话分组、
 * 轮次顺序与「接着上一轮追问」都依赖它们，重新分配时间会把同一次咨询的追问拆散。
 *
 * 去重按整条记录的规范化内容（含时间与会话 id），因此重复导入同一个包不会堆出
 * 重复记录，而同一个问题在不同时间问两次仍会各自保留——咨询不做指纹去重，
 * 重复提问本来就是用户的权利。
 */
async function appendConsultHistory(
	turns: BackupConsultTurn[],
): Promise<BackupImportSummary['consultHistory']> {
	const existing = await db.consultLog.toArray()
	const seenKeys = new Set(
		existing.map((entry) => consultTurnKey(toConsultTurn(entry))),
	)
	const entries: ConsultLogEntry[] = []
	let skipped = 0

	for (const turn of turns) {
		const key = consultTurnKey(turn)

		if (seenKeys.has(key)) {
			skipped += 1
			continue
		}

		seenKeys.add(key)
		entries.push({
			createdAt: turn.createdAt,
			sessionId: turn.sessionId,
			question: turn.question,
			result: turn.result,
			rejected: turn.rejected,
			inputSummary: turn.inputSummary,
		})
	}

	if (entries.length > 0) {
		await db.consultLog.bulkAdd(entries)
	}

	return { added: entries.length, skipped }
}

async function upsertLists(lists: ProblemList[]): Promise<UpsertCount> {
	if (lists.length === 0) {
		return { added: 0, overwritten: 0 }
	}

	const existing = await db.problemLists.bulkGet(lists.map((list) => list.id))
	const overwritten = existing.filter((row) => row !== undefined).length

	await db.problemLists.bulkPut(lists)

	return { added: lists.length - overwritten, overwritten }
}

/**
 * 应用备份包。
 *
 * 语义是**合并**而不是替换：复用同一份主键覆盖同名数据，
 * 绝不删除库里已有而包里没有的内容（备份包用于恢复，不应成为误删入口）。
 */
export async function applyBackup(
	payload: BackupPayload,
	now: Date = new Date(),
): Promise<BackupImportSummary> {
	// 单事务：任一步失败整体回滚，避免出现「提交记录进了、分析历史没进」的半套数据。
	// 表超过 5 张后 Dexie 的变长参数重载不再匹配，改用数组形式登记
	return db.transaction(
		'rw',
		[
			db.submissions,
			db.analysisLog,
			db.consultLog,
			db.profile,
			db.problemLists,
		],
		async () => {
			const submissions = await putSubmissions(payload.submissions)
			const lists = await upsertLists(payload.lists)
			const analysisHistory = await appendAnalysisHistory(
				payload.analysisHistory,
				now,
			)
			const consultHistory = await appendConsultHistory(payload.consultHistory)
			let profile: BackupImportSummary['profile'] = 'unchanged'

			if (payload.profile !== null) {
				await db.profile.put({ ...payload.profile, id: PROFILE_RECORD_ID })
				profile = 'restored'
			}

			return {
				submissions: {
					added: submissions.imported,
					overwritten: submissions.overwritten,
				},
				analysisHistory,
				consultHistory,
				lists,
				profile,
			}
		},
	)
}

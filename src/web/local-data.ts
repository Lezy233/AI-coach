import { db } from './storage/db'

/**
 * 本机 Dexie 数据的整体统计与清空。
 *
 * 边界约定：本模块只处理 `AppDatabase` 内的用户数据；
 * AI 配置（含 API Key 的密文）在 localStorage / sessionStorage，
 * 由 `SettingsProvider.clearConfig` 负责。二者合起来才是「全部本地数据」，
 * 面板层需要同时调用，缺一不可——这正是「只清了配置、刷新后统计与账号仍在」
 * 那次误解的来源，故在此显式写清。
 */

export type LocalDataCounts = {
	submissions: number
	analysisHistory: number
	accounts: number
	lists: number
	/** 咨询记录条数（一问一答记一条） */
	consultTurns: number
	/** 单例表，有记录即 true */
	profile: boolean
}

export async function countLocalData(): Promise<LocalDataCounts> {
	const [submissions, analysisHistory, accounts, lists, consultTurns, profile] =
		await Promise.all([
			db.submissions.count(),
			db.analysisLog.count(),
			db.platformAccounts.count(),
			db.problemLists.count(),
			db.consultLog.count(),
			db.profile.count(),
		])

	return {
		submissions,
		analysisHistory,
		accounts,
		lists,
		consultTurns,
		profile: profile > 0,
	}
}

/**
 * 清空全部用户数据表。
 *
 * 用单事务保证「要么全空、要么全在」，避免清到一半失败后
 * 留下提交记录已删、分析历史还在的中间态。
 */
export async function clearLocalData(): Promise<void> {
	// 表超过 5 张后 Dexie 的变长参数重载不再匹配，改用数组形式
	await db.transaction(
		'rw',
		[
			db.submissions,
			db.analysisLog,
			db.platformAccounts,
			db.profile,
			db.problemLists,
			db.consultLog,
		],
		async () => {
			await Promise.all([
				db.submissions.clear(),
				db.analysisLog.clear(),
				db.platformAccounts.clear(),
				db.profile.clear(),
				db.problemLists.clear(),
				db.consultLog.clear(),
			])
		},
	)
}

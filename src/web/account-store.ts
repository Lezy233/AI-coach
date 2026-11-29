import type { AccountPlatform, PlatformAccount } from '../platforms/account'
import { db } from './storage/db'

/**
 * 平台账号的持久化。
 *
 * 与 AI 配置（ai-providers.ts）刻意分开：
 * - 账号是公开信息，不需要加密；
 * - 清除 AI 配置不应连带删除账号绑定。
 */
export function listAccounts(): Promise<PlatformAccount[]> {
	return db.platformAccounts.toArray()
}

/** 一个平台只保留一条绑定（主键即 platform） */
export function saveAccount(account: PlatformAccount): Promise<AccountPlatform> {
	return db.platformAccounts.put(account)
}

export function deleteAccount(platform: AccountPlatform): Promise<void> {
	return db.platformAccounts.delete(platform)
}

export function findAccount(
	accounts: PlatformAccount[],
	platform: AccountPlatform,
): PlatformAccount | undefined {
	return accounts.find((account) => account.platform === platform)
}

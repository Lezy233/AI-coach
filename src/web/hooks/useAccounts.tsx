import { useCallback, useEffect, useState } from 'react'
import type { AccountPlatform, PlatformAccount } from '../../platforms/account'
import { deleteAccount, listAccounts, saveAccount } from '../account-store'

/**
 * 平台账号绑定的读取与写入。
 * 数据量极小（每平台至多一条），因此写后整体重读即可，不需要增量更新。
 */
export function useAccounts() {
	const [accounts, setAccounts] = useState<PlatformAccount[]>([])
	const [ready, setReady] = useState(false)

	useEffect(() => {
		let cancelled = false

		void listAccounts().then((rows) => {
			if (!cancelled) {
				setAccounts(rows)
				setReady(true)
			}
		})

		return () => {
			cancelled = true
		}
	}, [])

	const save = useCallback(async (account: PlatformAccount) => {
		await saveAccount(account)
		setAccounts(await listAccounts())
	}, [])

	const remove = useCallback(async (platform: AccountPlatform) => {
		await deleteAccount(platform)
		setAccounts(await listAccounts())
	}, [])

	return { accounts, ready, save, remove }
}

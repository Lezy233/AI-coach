import { useEffect, useState } from 'react'
import type { Submission } from '../../domain/submission'
import { putSubmissions, readSubmissions } from '../submission-store'

/**
 * 提交记录的界面侧缓存。
 *
 * 写库统一走 `submission-store`（复合主键去重与计数都在那里），这个 hook 只
 * 负责「读一次、导入后刷新」，不提供按条改状态之类的写入口——判决来自平台，
 * 本地改判决会与库里的抓取结果打架，之前那套 markAC 正是因此被删掉。
 */
function useSubmissions() {
  const [subs, setSubs] = useState<Submission[]>([])

  useEffect(() => {
    let cancelled = false // cancelled 只防卸载不防覆盖

    void readSubmissions().then((rows) => {
      if (!cancelled) {
        setSubs(rows)
      }
    })

    return () => {
      cancelled = true
    }
  }, [])

  /** 外部直接改库（如整机备份恢复）之后，用它把界面状态同步回来 */
  const refresh = async () => {
    setSubs(await readSubmissions())
  }

  const importSubmissions = async (batch: Submission[]) => {
    const result = await putSubmissions(batch)
    await refresh()

    return result
  }

  return { subs, importSubmissions, refresh }
}

export default useSubmissions

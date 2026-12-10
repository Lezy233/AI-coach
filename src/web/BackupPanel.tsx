import { useId, useState, type ChangeEvent } from 'react'
import {
  createBackupFilename,
  parseBackupJson,
  serializeBackup,
} from './backup-format'
import {
  applyBackup,
  readBackupSource,
  type BackupImportSummary,
} from './backup-store'
import { Note } from './Note'
import { useSettings } from './hooks/useSettings'
import { clearLocalData, countLocalData, type LocalDataCounts } from './local-data'

type BackupStatus = 'idle' | 'busy' | 'success' | 'error'

type BackupPanelProps = {
  /** 数据落库或清空后，由外部刷新提交统计与账号绑定等界面状态 */
  onDataChanged: () => Promise<void>
}

function describeImport(summary: BackupImportSummary): string {
  const history = summary.analysisHistory.skipped > 0
    ? `分析历史 +${summary.analysisHistory.added}（跳过重复 ${summary.analysisHistory.skipped}）`
    : `分析历史 +${summary.analysisHistory.added}`

  const consult = summary.consultHistory.skipped > 0
    ? `咨询记录 +${summary.consultHistory.added}（跳过重复 ${summary.consultHistory.skipped}）`
    : `咨询记录 +${summary.consultHistory.added}`

  const parts = [
    `提交记录 +${summary.submissions.added}、覆盖 ${summary.submissions.overwritten}`,
    history,
    consult,
    `题单 +${summary.lists.added}、覆盖 ${summary.lists.overwritten}`,
    summary.profile === 'restored' ? '画像已恢复' : '画像保持不变',
  ]

  return `导入完成：${parts.join('；')}。`
}

function describeCounts(counts: LocalDataCounts): string {
  const parts = [
    `提交记录 ${counts.submissions} 条`,
    `分析历史 ${counts.analysisHistory} 条`,
    `咨询记录 ${counts.consultTurns} 条`,
    `账号绑定 ${counts.accounts} 个`,
    `题单 ${counts.lists} 个`,
    `画像 ${counts.profile ? '1 份' : '未设置'}`,
  ]

  return `将删除：${parts.join('、')}，并清除 AI 配置。此操作不可撤销。`
}

function downloadBackup(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')

  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

/**
 * 用户级数据备份：把本机的提交记录、分析历史、题单与画像打包下载，
 * 或从备份包恢复，或整体清空。
 *
 * 与上方「导入提交记录」的区别：那个只吃浏览器扩展采集的**单平台**信封，
 * 这里是整机全部数据，且写库走单事务合并（不删除库中多余数据）。
 *
 * 清空是两步的：先统计并展示将被删除的条数，确认后才执行，
 * 因为提交记录与分析历史一旦清掉只能靠备份包恢复。
 */
export function BackupPanel({ onDataChanged }: BackupPanelProps) {
  const titleId = useId()
  const inputId = useId()
  const feedbackId = useId()
  const { clearConfig } = useSettings()
  const [status, setStatus] = useState<BackupStatus>('idle')
  const [message, setMessage] = useState('')
  /** 待确认的清空统计；null 表示当前不在确认态 */
  const [pendingClear, setPendingClear] = useState<LocalDataCounts | null>(null)

  const isBusy = status === 'busy'

  const handleExport = async () => {
    setStatus('busy')
    setMessage('正在汇总本地数据…')

    try {
      const exportedAt = new Date()
      const source = await readBackupSource()
      const text = serializeBackup(source, exportedAt)

      downloadBackup(createBackupFilename(exportedAt), text)

      setStatus('success')
      setMessage(
        `已导出：提交 ${source.submissions.length} 条，分析历史 ${source.analysisHistory.length} 条，咨询记录 ${source.consultHistory.length} 条，题单 ${source.lists.length} 个，画像${source.profile === null ? '未设置' : '已包含'}。`,
      )
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误'

      setStatus('error')
      setMessage(`导出失败：${reason}`)
    }
  }

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]

    if (file === undefined) {
      return
    }

    setStatus('busy')
    setMessage(`正在导入 ${file.name}…`)

    try {
      const payload = parseBackupJson(await file.text())
      const summary = await applyBackup(payload)

      await onDataChanged()

      setStatus('success')
      setMessage(describeImport(summary))
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误'

      setStatus('error')
      setMessage(`导入失败：${reason}`)
    } finally {
      input.value = ''
    }
  }

  const handleAskClear = async () => {
    setStatus('busy')
    setMessage('正在统计本地数据…')

    try {
      const counts = await countLocalData()

      const empty = counts.submissions === 0 &&
        counts.analysisHistory === 0 &&
        counts.accounts === 0 &&
        counts.lists === 0 &&
        counts.consultTurns === 0 &&
        !counts.profile

      if (empty) {
        setPendingClear(null)
        setStatus('idle')
        setMessage('本机没有可清除的用户数据；AI 配置请到「设置 › AI 配置」用「清除 AI 配置」单独清理。')
        return
      }

      setPendingClear(counts)
      setStatus('idle')
      setMessage(describeCounts(counts))
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误'

      setStatus('error')
      setMessage(`统计失败：${reason}`)
    }
  }

  const handleCancelClear = () => {
    setPendingClear(null)
    setStatus('idle')
    setMessage('已取消清除，本地数据未做改动。')
  }

  const handleConfirmClear = async () => {
    setStatus('busy')
    setMessage('正在清除本地数据…')

    try {
      // 两处数据源都要清：Dexie 表 + AI 配置密文（后者同时同步 React 状态）
      await clearLocalData()
      clearConfig()
      await onDataChanged()

      setPendingClear(null)
      setStatus('success')
      setMessage('已清除本机全部用户数据（含 AI 配置）。')
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误'

      setStatus('error')
      setMessage(`清除失败：${reason}`)
    }
  }

  return (
    <section
      className="backup-panel"
      aria-labelledby={titleId}
      aria-busy={isBusy}
    >
      <h2 id={titleId}>数据备份</h2>

      <p className="backup-note">
        备份包包含提交记录、分析历史、咨询记录、题单与画像，<strong>不包含 API Key 与平台账号绑定</strong>。
      </p>
      <Note summary="导入是合并，不会删掉本机已有数据">
        导入按主键覆盖同名数据，不会删除本机已有的其它记录。
        清空则相反：它会删掉上面全部内容，只能靠事先导出的备份包恢复。
      </Note>

      <div className="backup-actions">
        <button
          type="button"
          className="backup-primary"
          onClick={handleExport}
          disabled={isBusy}
        >
          {isBusy ? '处理中…' : '导出全部数据'}
        </button>
      </div>

      <label className="backup-label" htmlFor={inputId}>
        从备份包恢复
      </label>
      <input
        id={inputId}
        className="backup-file"
        type="file"
        accept=".json,application/json"
        disabled={isBusy}
        aria-describedby={feedbackId}
        onChange={handleFileChange}
      />

      {message !== '' && (
        <p
          id={feedbackId}
          className="backup-feedback"
          data-kind={status}
          role={status === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          {message}
        </p>
      )}

      <div className="backup-danger-zone">
        <h3>危险操作</h3>
        <p className="backup-hint">
          清除会删除本机全部用户数据与 AI 配置，<strong>不可撤销</strong>；先导出一份备份包即可完整恢复。
        </p>

        {pendingClear === null ? (
          <div className="backup-actions">
            <button
              type="button"
              className="backup-danger"
              onClick={() => void handleAskClear()}
              disabled={isBusy}
            >
              清除全部本地数据
            </button>
          </div>
        ) : (
          <div className="backup-confirm" role="group" aria-label="确认清除全部本地数据">
            <button
              type="button"
              className="backup-danger"
              onClick={() => void handleConfirmClear()}
              disabled={isBusy}
            >
              确认清除
            </button>
            <button
              type="button"
              className="backup-secondary"
              onClick={handleCancelClear}
              disabled={isBusy}
              autoFocus
            >
              取消
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

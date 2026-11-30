import { useId, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, PROFILE_RECORD_ID, type UserProfileRecord } from './storage/db'

type ProfileStatus = 'idle' | 'busy' | 'success' | 'error'

type ProfileDraft = {
  displayName: string
  goal: string
  notes: string
}

function toDraft(record: UserProfileRecord | null): ProfileDraft {
  if (record === null) {
    return { displayName: '', goal: '', notes: '' }
  }

  return {
    displayName: record.displayName,
    goal: record.goal,
    notes: record.notes,
  }
}

/**
 * 用户画像面板。
 *
 * 画像存在 `profile` 单例表里，主键固定为 `PROFILE_RECORD_ID`，所以写入一律用
 * `put` 覆盖同一条记录——刷新页面后仍只有一份画像，不会出现重复行。
 *
 * 读取用 `useLiveQuery`：备份恢复或整体清空后，界面会自动跟随库内状态。
 * 表单内部状态只在挂载时从库里取一次；App 层在导入/清空后会给本面板换 key 重新挂载，
 * 因此不需要在 effect 里同步 state（那样会覆盖用户正在输入的内容）。
 */
export function ProfilePanel() {
  const titleId = useId()
  const noteId = useId()

  const record = useLiveQuery(
    async () => (await db.profile.get(PROFILE_RECORD_ID)) ?? null,
    [],
  )

  return (
    <section className="profile-panel" aria-labelledby={titleId}>
      <h2 id={titleId}>用户画像</h2>
      <p className="profile-note" id={noteId}>
        画像只保存在本机 IndexedDB，生成分析时会随 prompt 发送给模型；
        三项都可以留空，留空即视为未提供该信息。
      </p>

      {record === undefined ? (
        <p className="profile-feedback" data-kind="idle" role="status" aria-live="polite">
          正在读取画像…
        </p>
      ) : (
        <ProfileForm initial={toDraft(record)} describedBy={noteId} />
      )}
    </section>
  )
}

type ProfileFormProps = {
  initial: ProfileDraft
  describedBy: string
}

function ProfileForm({ initial, describedBy }: ProfileFormProps) {
  const nameId = useId()
  const goalId = useId()
  const notesId = useId()
  const [draft, setDraft] = useState<ProfileDraft>(initial)
  const [status, setStatus] = useState<ProfileStatus>('idle')
  const [message, setMessage] = useState('画像可选；写得越具体，建议越贴合你的目标与约束。')

  const isBusy = status === 'busy'

  const update = (patch: Partial<ProfileDraft>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setStatus('idle')
    setMessage('有未保存的修改。')
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setStatus('busy')
    setMessage('正在保存画像…')

    try {
      const updatedAt = new Date()

      await db.profile.put({
        id: PROFILE_RECORD_ID,
        displayName: draft.displayName.trim(),
        goal: draft.goal.trim(),
        notes: draft.notes.trim(),
        updatedAt,
      })

      setStatus('success')
      setMessage(
        `已保存到本机（${updatedAt.toLocaleString('zh-CN')}），刷新页面后仍然保留。`,
      )
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误'

      setStatus('error')
      setMessage(`保存失败：${reason}`)
    }
  }

  return (
    <form
      className="profile-form"
      aria-describedby={describedBy}
      aria-busy={isBusy}
      onSubmit={(event) => void handleSubmit(event)}
    >
      <div className="settings-field">
        <label htmlFor={nameId}>希望被称呼的名字</label>
        <input
          id={nameId}
          type="text"
          value={draft.displayName}
          maxLength={60}
          placeholder="例如：小明"
          disabled={isBusy}
          onChange={(event) => update({ displayName: event.target.value })}
        />
      </div>

      <div className="settings-field">
        <label htmlFor={goalId}>练习目标</label>
        <textarea
          id={goalId}
          value={draft.goal}
          rows={2}
          maxLength={500}
          placeholder="例如：三个月内稳定通过 Div.2 C"
          disabled={isBusy}
          onChange={(event) => update({ goal: event.target.value })}
        />
      </div>

      <div className="settings-field">
        <label htmlFor={notesId}>薄弱点 / 时间安排等补充</label>
        <textarea
          id={notesId}
          value={draft.notes}
          rows={4}
          maxLength={2000}
          placeholder="例如：图论和 DP 比较弱，工作日每天只有一小时，周末可以多练"
          disabled={isBusy}
          onChange={(event) => update({ notes: event.target.value })}
        />
      </div>

      <div className="profile-actions">
        <button type="submit" className="profile-primary" disabled={isBusy}>
          {isBusy ? '保存中…' : '保存画像'}
        </button>
      </div>

      <p
        className="profile-feedback"
        data-kind={status}
        role={status === 'error' ? 'alert' : 'status'}
        aria-live="polite"
      >
        {message}
      </p>
    </form>
  )
}

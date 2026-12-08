import { useId, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  PROFILE_LEVEL_LABELS,
  PROFILE_LEVELS,
  type ProfileLevel,
} from '../domain/profile'
import { db, PROFILE_RECORD_ID, type UserProfileRecord } from './storage/db'

type ProfileStatus = 'idle' | 'busy' | 'success' | 'error'

type ProfileDraft = {
  displayName: string
  level: ProfileLevel
  focus: string
  shortTermGoal: string
  longTermGoal: string
  /** 输入框里的原文：空串表示未填写，落库时转成 null */
  weeklyProblems: string
  notes: string
}

function toDraft(record: UserProfileRecord | null): ProfileDraft {
  if (record === null) {
    return {
      displayName: '',
      level: 'unspecified',
      focus: '',
      shortTermGoal: '',
      longTermGoal: '',
      weeklyProblems: '',
      notes: '',
    }
  }

  return {
    displayName: record.displayName,
    level: record.level,
    focus: record.focus,
    shortTermGoal: record.shortTermGoal,
    longTermGoal: record.longTermGoal,
    weeklyProblems: record.weeklyProblems === null ? '' : String(record.weeklyProblems),
    notes: record.notes,
  }
}

/**
 * 把题量输入框的原文收敛成落库值。
 *
 * 空串是「未填写」而不是 0——两者对模型的意义完全不同（0 会被读成「这周一道题都别做」）。
 * 非数字、负数与小数一律视为未填写，交由界面提示，不静默改成别的值。
 */
function parseWeeklyProblems(raw: string): number | null {
  const trimmed = raw.trim()

  if (!/^\d+$/.test(trimmed)) {
    return null
  }

  const value = Number(trimmed)

  return Number.isSafeInteger(value) ? value : null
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
        画像只保存在本机 IndexedDB，生成分析或咨询时会随 prompt 发送给模型；
        每一项都可以留空，留空即视为未提供该信息。写得越具体，建议越贴合你的目标与约束。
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
  const levelId = useId()
  const focusId = useId()
  const shortId = useId()
  const longId = useId()
  const weeklyId = useId()
  const notesId = useId()
  const [draft, setDraft] = useState<ProfileDraft>(initial)
  const [status, setStatus] = useState<ProfileStatus>('idle')
  const [message, setMessage] = useState('画像可选；水平定位与每周题量会直接影响建议的粒度与推荐量。')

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
      const weeklyProblems = parseWeeklyProblems(draft.weeklyProblems)

      await db.profile.put({
        id: PROFILE_RECORD_ID,
        displayName: draft.displayName.trim(),
        level: draft.level,
        focus: draft.focus.trim(),
        shortTermGoal: draft.shortTermGoal.trim(),
        longTermGoal: draft.longTermGoal.trim(),
        weeklyProblems,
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
        <label htmlFor={levelId}>水平定位</label>
        <select
          id={levelId}
          value={draft.level}
          disabled={isBusy}
          onChange={(event) => update({ level: event.target.value as ProfileLevel })}
        >
          {PROFILE_LEVELS.map((level) => (
            <option key={level} value={level}>
              {PROFILE_LEVEL_LABELS[level]}
            </option>
          ))}
        </select>
        <p className="settings-hint">
          只影响建议的粒度，不会切换成另一套教练话术；定位变了，历史分析仍然连续。
        </p>
      </div>

      <div className="settings-field">
        <label htmlFor={focusId}>专攻方向 / 薄弱点</label>
        <textarea
          id={focusId}
          value={draft.focus}
          rows={2}
          maxLength={500}
          placeholder="例如：队伍里我负责图论与数据结构；DP 和数论比较弱"
          disabled={isBusy}
          onChange={(event) => update({ focus: event.target.value })}
        />
      </div>

      <div className="settings-field">
        <label htmlFor={shortId}>短期目标</label>
        <textarea
          id={shortId}
          value={draft.shortTermGoal}
          rows={2}
          maxLength={500}
          placeholder="例如：两周内过完线段树专题；下周新生赛前把图论模板过一遍"
          disabled={isBusy}
          onChange={(event) => update({ shortTermGoal: event.target.value })}
        />
      </div>

      <div className="settings-field">
        <label htmlFor={longId}>长期目标</label>
        <textarea
          id={longId}
          value={draft.longTermGoal}
          rows={2}
          maxLength={500}
          placeholder="例如：蓝桥杯省二；Codeforces 橙名；XCPC 银牌"
          disabled={isBusy}
          onChange={(event) => update({ longTermGoal: event.target.value })}
        />
      </div>

      <div className="settings-field">
        <label htmlFor={weeklyId}>每周可投入题量</label>
        <input
          id={weeklyId}
          type="text"
          inputMode="numeric"
          value={draft.weeklyProblems}
          maxLength={4}
          placeholder="例如：40"
          disabled={isBusy}
          onChange={(event) => update({ weeklyProblems: event.target.value })}
        />
        <p className="settings-hint">
          填你实际能做完的题数，不是理想值。它是建议推荐量的上限；留空表示不设上限。
        </p>
      </div>

      <div className="settings-field">
        <label htmlFor={notesId}>补充说明</label>
        <textarea
          id={notesId}
          value={draft.notes}
          rows={4}
          maxLength={2000}
          placeholder="例如：工作日每天只有一小时，周末可以多练；比赛偏好 XCPC 赛制"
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

import { useEffect, useId, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { hasDemoData, loadDemoData, removeDemoData } from './demo-data'
import { countLocalData } from './local-data'
import {
  onOnboardingReset,
  readOnboardingDismissed,
  writeOnboardingDismissed,
} from './onboarding-storage'
import { Note } from './Note'
import { PrivacyNote } from './PrivacyNote'

type OnboardingStatus = 'idle' | 'busy' | 'success' | 'error'

/** 平台能力差异：新手最容易卡在「为什么洛谷没有同步按钮」这一步 */
const PLATFORM_CAPABILITIES: readonly {
  platform: string
  sync: string
  note: string
}[] = [
  { platform: 'Codeforces', sync: '可一键同步', note: '官方公开接口，填 handle 即可，含 Gym 提交' },
  { platform: 'AtCoder', sync: '可一键同步', note: '经第三方 kenkoooo 获取，提交记录有数分钟延迟' },
  { platform: '洛谷', sync: '需扩展导入', note: '接口依赖登录态，须由浏览器扩展抓取后导出 JSON 导入（扩展在同一行的「下载扩展」里获取）' },
  { platform: 'QOJ / 牛客', sync: '需扩展导入', note: '页面无跨域头，同样由扩展在站内抓取后导入' },
]

type OnboardingPanelProps = {
  /** 示例数据落库或移除后，由外部刷新提交统计等界面状态 */
  onDataChanged: () => Promise<void>
  /** 新手引导只在概览页出现：其它页面是来做事的，不该被三步说明挡住 */
  showGuide?: boolean
}

/**
 * 新手引导。
 *
 * 只在**本机确实没有任何数据**时出现；一旦用户导入、绑定或载入示例数据，它就让位给
 * 真实界面。关闭状态记在 localStorage，可在「设置 › 诊断」重新打开。
 *
 * 示例数据横幅的显示条件与引导不同：只要本机还留着示例数据就必须一直可见，
 * 否则用户会在不知情的情况下把示例提交当成自己的训练记录。
 */
export function OnboardingPanel({ onDataChanged, showGuide = true }: OnboardingPanelProps) {
  const titleId = useId()
  const counts = useLiveQuery(countLocalData, [])
  const demoPresent = useLiveQuery(hasDemoData, [])
  const [dismissed, setDismissed] = useState(readOnboardingDismissed)
  const [status, setStatus] = useState<OnboardingStatus>('idle')
  const [message, setMessage] = useState('')

  useEffect(() => onOnboardingReset(() => setDismissed(false)), [])

  const isBusy = status === 'busy'

  const handleLoadDemo = async () => {
    setStatus('busy')
    setMessage('正在写入示例数据…')

    try {
      await loadDemoData()
      await onDataChanged()
      setStatus('success')
      setMessage('示例数据已写入：17 条提交、1 次体检、1 轮咨询。')
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误'

      setStatus('error')
      setMessage(`写入示例数据失败：${reason}`)
    }
  }

  const handleRemoveDemo = async () => {
    setStatus('busy')
    setMessage('正在移除示例数据…')

    try {
      await removeDemoData()
      await onDataChanged()
      setStatus('success')
      setMessage('示例数据已移除，你自己的记录未受改动。')
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误'

      setStatus('error')
      setMessage(`移除示例数据失败：${reason}`)
    }
  }

  const handleDismiss = () => {
    writeOnboardingDismissed(true)
    setDismissed(true)
  }

  // 读取中不渲染：先闪一下再消失比一直不出现更容易让人困惑
  if (counts === undefined || demoPresent === undefined) {
    return null
  }

  const isEmpty =
    counts.submissions === 0 &&
    counts.analysisHistory === 0 &&
    counts.consultTurns === 0 &&
    counts.accounts === 0 &&
    counts.lists === 0 &&
    !counts.profile

  const showGuidePanel = isEmpty && !dismissed && showGuide
  const showDemoBanner = demoPresent

  if (!showGuidePanel && !showDemoBanner) {
    return null
  }

  return (
    <section className="onboarding-panel" aria-labelledby={titleId}>
      {showGuidePanel && (
        <>
          <h2 id={titleId}>欢迎使用 AI 教练</h2>
          <p className="onboarding-lead">
            读你的提交记录给出下一阶段的训练建议（<strong>体检</strong>），
            也随时回答你的提问（<strong>咨询</strong>）。三步就能用起来：
          </p>

          <ol className="onboarding-paths">
            <li>
              到「设置 › 账号与画像」写下水平定位与目标，并绑定平台账号。
            </li>
            <li>
              让提交记录进来：Codeforces / AtCoder 绑定后可一键同步；洛谷、QOJ 与牛客用浏览器扩展导出后到「设置 › 数据」导入，扩展在「设置 › 账号与画像 › 洛谷」里下载。
            </li>
            <li>
              到「体检」生成分析，或到「咨询」直接提问。
            </li>
          </ol>

          <Note summary="各平台能拿到什么">
            <table className="onboarding-table">
              <thead>
                <tr>
                  <th scope="col">平台</th>
                  <th scope="col">提交记录</th>
                  <th scope="col">说明</th>
                </tr>
              </thead>
              <tbody>
                {PLATFORM_CAPABILITIES.map((row) => (
                  <tr key={row.platform}>
                    <th scope="row">{row.platform}</th>
                    <td>{row.sync}</td>
                    <td>{row.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Note>

          <div className="onboarding-actions">
            <button
              type="button"
              className="onboarding-primary"
              disabled={isBusy}
              onClick={() => void handleLoadDemo()}
            >
              {isBusy ? '处理中…' : '载入示例数据'}
            </button>
            <button
              type="button"
              className="onboarding-secondary"
              disabled={isBusy}
              onClick={handleDismiss}
            >
              我知道了，先看界面
            </button>
          </div>

          <PrivacyNote />
        </>
      )}

      {showDemoBanner && (
        <div className="onboarding-demo-banner">
          <p>
            当前本机包含<strong>示例数据</strong>（17 条洛谷提交、1 次体检、1 轮咨询）。
            它们只是演示用，绑定自己的账号前请先移除，否则会混进你的统计。
          </p>
          <button
            type="button"
            className="onboarding-secondary"
            disabled={isBusy}
            onClick={() => void handleRemoveDemo()}
          >
            移除示例数据
          </button>
        </div>
      )}

      {message !== '' && (
        <p
          className="onboarding-feedback"
          data-kind={status}
          role={status === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          {message}
        </p>
      )}
    </section>
  )
}

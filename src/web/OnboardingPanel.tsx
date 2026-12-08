import { useEffect, useId, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { hasDemoData, loadDemoData, removeDemoData } from './demo-data'
import { countLocalData } from './local-data'
import {
  onOnboardingReset,
  readOnboardingDismissed,
  writeOnboardingDismissed,
} from './onboarding-storage'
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
  { platform: '洛谷', sync: '需扩展导入', note: '接口依赖登录态，须由浏览器扩展抓取后导出 JSON 导入' },
  { platform: 'QOJ / 牛客', sync: '需扩展导入', note: '页面无跨域头，同样由扩展在站内抓取后导入' },
]

type OnboardingPanelProps = {
  /** 示例数据落库或移除后，由外部刷新提交统计等界面状态 */
  onDataChanged: () => Promise<void>
}

/**
 * 新手引导。
 *
 * 只在**本机确实没有任何数据**时出现；一旦用户导入、绑定或载入示例数据，它就让位给
 * 真实界面。关闭状态记在 localStorage，可在「AI 配置」面板重新打开。
 *
 * 示例数据横幅的显示条件与引导不同：只要本机还留着示例数据就必须一直可见，
 * 否则用户会在不知情的情况下把示例提交当成自己的训练记录。
 */
export function OnboardingPanel({ onDataChanged }: OnboardingPanelProps) {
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
      setMessage('示例数据已写入：17 条提交、1 次体检、1 轮咨询。往下滚动即可查看效果。')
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

  const showGuide = isEmpty && !dismissed
  const showDemoBanner = demoPresent

  if (!showGuide && !showDemoBanner) {
    return null
  }

  return (
    <section className="onboarding-panel" aria-labelledby={titleId}>
      {showGuide && (
        <>
          <h2 id={titleId}>欢迎使用 AI 教练</h2>
          <p className="onboarding-lead">
            它做两件事：<strong>体检</strong>——读你的提交记录，给出下一阶段的训练建议；
            <strong>咨询</strong>——你随时提问，它结合你的画像、题单进度与内置知识库直接回答。
            两者共用同一套上下文，只是注入内容与输出格式不同。
          </p>

          <h3>先选一条路</h3>
          <ol className="onboarding-paths">
            <li>
              <strong>我有备份包</strong>：到「数据备份」面板选文件导入，提交、分析、咨询、题单与画像会一起恢复。
            </li>
            <li>
              <strong>我从零开始</strong>：先在「用户画像」写下水平定位与目标，再到「账号绑定」填平台账号并同步，
              最后点「生成分析」或直接在「AI 咨询」提问。
            </li>
            <li>
              <strong>我先看看效果</strong>：载入一份示例数据，不花任何 API 额度就能看到体检与咨询的产出长什么样。
            </li>
          </ol>

          <h3>各平台能拿到什么</h3>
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

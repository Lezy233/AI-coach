/**
 * 新手引导的关闭状态。
 *
 * 单独成文件而不是放在 `OnboardingPanel.tsx`：面板文件只导出组件，
 * 混出非组件导出会破坏 Fast Refresh。
 */

const DISMISSED_KEY = 'ai-coach:onboarding-dismissed'

/**
 * 重新打开引导时广播的事件。
 *
 * 关闭状态存在 localStorage，而同页写入不会触发 `storage` 事件，
 * 因此设置面板主动广播一次，让引导面板立刻重新挂载。
 */
const RESET_EVENT = 'ai-coach:onboarding-reset'

export function readOnboardingDismissed(): boolean {
  try {
    return globalThis.localStorage?.getItem(DISMISSED_KEY) === '1'
  } catch {
    // 隐私模式下 localStorage 可能不可用：按未关闭处理，最多让引导多显示一次
    return false
  }
}

export function writeOnboardingDismissed(value: boolean): void {
  try {
    if (value) {
      globalThis.localStorage?.setItem(DISMISSED_KEY, '1')
    } else {
      globalThis.localStorage?.removeItem(DISMISSED_KEY)
    }
  } catch {
    // 写不进去不影响功能：本次会话内的 state 仍然生效
  }
}

/** 让设置面板能把已关闭的引导重新打开 */
export function resetOnboardingDismissed(): void {
  writeOnboardingDismissed(false)
  globalThis.dispatchEvent?.(new Event(RESET_EVENT))
}

export function onOnboardingReset(handler: () => void): () => void {
  globalThis.addEventListener?.(RESET_EVENT, handler)

  return () => {
    globalThis.removeEventListener?.(RESET_EVENT, handler)
  }
}

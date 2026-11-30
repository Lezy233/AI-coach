import { useId, useState } from 'react'
import {
  AI_PROVIDERS,
  DEFAULT_ANONYMOUS,
  getModels,
  getProvider,
  maskApiKey,
  normalizeAIConfig,
  resolveBaseUrl,
  testConnection,
  type AIConfig,
  type ConnectionTestResult,
} from './ai-providers'
import { useSettings } from './hooks/useSettings'

type Feedback = {
  kind: 'idle' | 'success' | 'error'
  message: string
}

type Draft = {
  providerId: AIConfig['providerId']
  apiKey: string
  model: string
  baseUrl: string
  anonymous: boolean
}

function toDraft(config: AIConfig): Draft {
  return {
    providerId: config.providerId,
    apiKey: config.apiKey,
    model: config.model,
    baseUrl: config.baseUrl ?? '',
    anonymous: config.anonymous,
  }
}

function storageHint(anonymous: boolean): string {
  return anonymous
    ? '匿名模式：配置加密后保存在当前标签页的 sessionStorage，关闭浏览器即自动清除。'
    : '持久模式：配置加密后保存在 localStorage，关闭浏览器后仍会保留。'
}

/**
 * 最简 AI 配置面板：选择服务商 → 填 API Key → 选模型 → 测试连接 → 保存。
 * 目前只保留 DeepSeek 与智谱 GLM 两家，配置以 AES-GCM 密文存储。
 */
export function SettingsPanel() {
  const { ready } = useSettings()
  const titleId = useId()

  if (!ready) {
    return (
      <section className="settings-section" aria-labelledby={titleId}>
        <h2 id={titleId}>AI 配置</h2>
        <p className="settings-status" role="status" aria-live="polite">
          正在读取本地配置…
        </p>
      </section>
    )
  }

  return <SettingsForm />
}

function SettingsForm() {
  const { settings, saveConfig, clearConfig } = useSettings()
  const titleId = useId()
  const keyId = useId()
  const baseUrlId = useId()

  const [draft, setDraft] = useState<Draft>(() => toDraft(settings))
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>({
    kind: 'idle',
    message: storageHint(settings.anonymous),
  })

  const provider = getProvider(draft.providerId)
  const models = getModels(draft.providerId)
  const providerName = provider?.name ?? draft.providerId
  const defaultBaseUrl = provider?.baseUrl ?? ''
  const canSave = draft.apiKey.trim() !== '' && draft.model !== ''

  const update = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setFeedback({ kind: 'idle', message: '记得点击「保存配置」使其生效。' })
  }

  const handleProviderChange = (providerId: string) => {
    const nextProvider = getProvider(providerId)

    if (nextProvider === undefined) {
      return
    }

    setDraft((current) => ({
      ...current,
      providerId: nextProvider.id,
      model: nextProvider.models[0]?.id ?? '',
      baseUrl: '',
    }))
    setFeedback({ kind: 'idle', message: '已切换服务商，模型已重置为默认值。' })
  }

  const handleTest = async () => {
    setTesting(true)
    setFeedback({ kind: 'idle', message: '正在测试连接…' })

    const result: ConnectionTestResult = await testConnection(
      normalizeAIConfig(draft),
    )

    setTesting(false)
    setFeedback({
      kind: result.ok ? 'success' : 'error',
      message: `${result.message}（${result.latencyMs} ms）`,
    })
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (!canSave) {
      setFeedback({ kind: 'error', message: '请填写 API Key 并选择模型。' })
      return
    }

    setSaving(true)

    try {
      const config = normalizeAIConfig(draft)

      await saveConfig(config)
      setDraft(toDraft(config))
      setFeedback({ kind: 'success', message: `已保存配置。${storageHint(config.anonymous)}` })
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误'
      setFeedback({ kind: 'error', message: `保存失败：${reason}` })
    } finally {
      setSaving(false)
    }
  }

  const handleClear = () => {
    clearConfig()
    setDraft(toDraft(normalizeAIConfig({ anonymous: DEFAULT_ANONYMOUS })))
    setShowKey(false)
    setFeedback({
      kind: 'success',
      message: '已清除 AI 配置。提交记录、分析历史与账号绑定仍保留在本机，如需一并删除请用「数据备份」面板的「清除全部本地数据」。',
    })
  }

  return (
    <section className="settings-section" aria-labelledby={titleId}>
      <h2 id={titleId}>AI 配置</h2>
      <p className="settings-summary">
        当前：{providerName} · {settings.model} · {maskApiKey(settings.apiKey)}
        <span className="settings-summary-url">（{resolveBaseUrl(settings)}）</span>
      </p>

      <form className="settings-form" onSubmit={handleSubmit}>
        <div className="settings-field">
          <label htmlFor={`${titleId}-provider`}>服务商</label>
          <select
            id={`${titleId}-provider`}
            value={draft.providerId}
            onChange={(event) => handleProviderChange(event.target.value)}
          >
            {AI_PROVIDERS.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </div>

        <div className="settings-field">
          <label htmlFor={keyId}>API Key</label>
          <div className="settings-inline">
            <input
              id={keyId}
              type={showKey ? 'text' : 'password'}
              value={draft.apiKey}
              autoComplete="off"
              spellCheck={false}
              placeholder="粘贴 API Key…"
              onChange={(event) => update({ apiKey: event.target.value })}
            />
            <button
              type="button"
              className="settings-secondary"
              onClick={() => setShowKey((current) => !current)}
            >
              {showKey ? '隐藏' : '显示'}
            </button>
          </div>
        </div>

        <div className="settings-field">
          <label htmlFor={baseUrlId}>Base URL</label>
          <input
            id={baseUrlId}
            type="url"
            value={draft.baseUrl}
            spellCheck={false}
            placeholder={defaultBaseUrl}
            onChange={(event) => update({ baseUrl: event.target.value })}
          />
          <p className="settings-hint">
            留空使用默认地址 {defaultBaseUrl}；填写代理地址可绕开浏览器跨域限制。
          </p>
        </div>

        <div className="settings-field">
          <label htmlFor={`${titleId}-model`}>模型</label>
          <select
            id={`${titleId}-model`}
            value={draft.model}
            onChange={(event) => update({ model: event.target.value })}
          >
            {models.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </div>

        <label className="settings-checkbox">
          <input
            type="checkbox"
            checked={draft.anonymous}
            onChange={(event) => update({ anonymous: event.target.checked })}
          />
          <span>匿名模式（关闭浏览器后自动清除配置）</span>
        </label>

        <p className="settings-hint">{storageHint(draft.anonymous)}</p>

        {provider?.note !== undefined && (
          <p className="settings-note">{provider.note}</p>
        )}

        <div className="settings-actions">
          <button type="submit" className="settings-primary" disabled={!canSave || saving}>
            {saving ? '保存中…' : '保存配置'}
          </button>
          <button
            type="button"
            className="settings-secondary"
            disabled={testing || draft.apiKey.trim() === ''}
            onClick={() => void handleTest()}
          >
            {testing ? '测试中…' : '测试连接'}
          </button>
          <button
            type="button"
            className="settings-danger"
            onClick={handleClear}
          >
            清除 AI 配置
          </button>
        </div>
      </form>

      <p
        className="settings-status"
        data-kind={feedback.kind}
        role={feedback.kind === 'error' ? 'alert' : 'status'}
        aria-live="polite"
      >
        {feedback.message}
      </p>
    </section>
  )
}

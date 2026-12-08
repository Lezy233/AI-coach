import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  AI_PROVIDERS,
  DEFAULT_ANONYMOUS,
  getCatalogId,
  getProvider,
  maskApiKey,
  normalizeAIConfig,
  resolveBaseUrl,
  testConnection,
  type AIConfig,
  type ConnectionTestResult,
} from './ai-providers'
import {
  BUDGET_TIERS,
  CONTEXT_TIER_LABELS,
  OUTPUT_TIER_LABELS,
  contextBudgetBounds,
  contextBudgetForTier,
  getCatalog,
  listReasoningChoices,
  maxTokensForTier,
  mergeModelOptions,
  reasoningChoiceLabel,
  resolveModelSpec,
  type BudgetTier,
} from './model-catalog'
import { REASONING_WIRE_VERIFIED, hasReasoningWire } from './reasoning-wire'
import { resetOnboardingDismissed } from './onboarding-storage'
import { PrivacyNote } from './PrivacyNote'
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
  /** 空串表示「跟随厂商默认」 */
  reasoningEffort: string
  /** 输出上限档位；`auto` 表示不发送 `max_tokens` */
  maxTokensTier: BudgetTier
  /** 注入预算档位；`auto` 表示按模型窗口自动推导 */
  contextBudgetTier: BudgetTier
}

function toDraft(config: AIConfig): Draft {
  return {
    providerId: config.providerId,
    apiKey: config.apiKey,
    model: config.model,
    baseUrl: config.baseUrl ?? '',
    anonymous: config.anonymous,
    reasoningEffort: config.reasoningEffort ?? '',
    maxTokensTier: config.maxTokensTier ?? 'auto',
    contextBudgetTier: config.contextBudgetTier ?? 'auto',
  }
}

function toConfig(draft: Draft): AIConfig {
  return normalizeAIConfig({
    providerId: draft.providerId,
    apiKey: draft.apiKey,
    model: draft.model,
    baseUrl: draft.baseUrl,
    anonymous: draft.anonymous,
    reasoningEffort: draft.reasoningEffort,
    maxTokensTier: draft.maxTokensTier,
    contextBudgetTier: draft.contextBudgetTier,
  })
}

function storageHint(anonymous: boolean): string {
	return anonymous
		? '不保存 Key：配置加密后只存在当前标签页的 sessionStorage，关闭浏览器即自动清除。它只影响 Key 存不存盘，不会匿名化你发给模型的数据。'
		: '保存 Key：配置加密后写入 localStorage，关闭浏览器后仍会保留。它只影响 Key 存不存盘，不会匿名化你发给模型的数据。'
}

// ---------------------------------------------------------------------------
// 上游可用模型列表缓存
// ---------------------------------------------------------------------------

const LIVE_MODELS_KEY = 'ai-coach:live-models'

type LiveModelEntry = {
  ids: string[]
  checkedAt: string
}

type LiveModelCache = Record<string, LiveModelEntry>

function liveStorage(anonymous: boolean): Storage | undefined {
  const storage = anonymous ? globalThis.sessionStorage : globalThis.localStorage

  return storage ?? undefined
}

/** 只缓存模型 ID，不含任何凭据；跟随配置的存储位置，匿名模式同样不落盘 */
function readLiveCache(anonymous: boolean): LiveModelCache {
  try {
    const raw = liveStorage(anonymous)?.getItem(LIVE_MODELS_KEY)

    if (raw === null || raw === undefined) {
      return {}
    }

    const parsed = JSON.parse(raw) as unknown

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {}
    }

    const cache: LiveModelCache = {}

    for (const [providerId, entry] of Object.entries(parsed)) {
      if (
        typeof entry === 'object' && entry !== null
        && Array.isArray((entry as LiveModelEntry).ids)
      ) {
        const ids = (entry as LiveModelEntry).ids.filter(
          (id): id is string => typeof id === 'string' && id !== '',
        )
        const checkedAt = (entry as LiveModelEntry).checkedAt

        cache[providerId] = {
          ids,
          checkedAt: typeof checkedAt === 'string' ? checkedAt : '',
        }
      }
    }

    return cache
  } catch {
    return {}
  }
}

function writeLiveCache(anonymous: boolean, cache: LiveModelCache): void {
  try {
    liveStorage(anonymous)?.setItem(LIVE_MODELS_KEY, JSON.stringify(cache))
  } catch {
    // 隐私模式或配额已满：缓存丢了不影响功能，下拉会退化成纯目录
  }
}

function formatTokenCount(value: number): string {
  return value.toLocaleString('en-US')
}

function formatCheckedAt(checkedAt: string | null): string {
  if (checkedAt === null || checkedAt === '') {
    return '尚未拉取'
  }

  const date = new Date(checkedAt)

  return Number.isNaN(date.getTime()) ? '未知' : date.toLocaleString('zh-CN')
}

type TierGroupProps = {
  legend: string
  name: string
  value: BudgetTier
  labels: Record<BudgetTier, string>
  /** 档位旁展示的实际数值，例如「约 96,000」或「不发送」 */
  describe: (tier: BudgetTier) => string
  hint: string
  onChange: (tier: BudgetTier) => void
}

/**
 * 语义档位单选组。
 *
 * 刻意不用数字输入框：预算的合法区间由模型窗口决定，用户没法判断「137000」意味着什么，
 * 但能判断「省 / 均衡 / 充分」。档位按比例存储，换模型后不会悄悄越界或变成另一个含义。
 */
function TierGroup({ legend, name, value, labels, describe, hint, onChange }: TierGroupProps) {
  return (
    <fieldset className="settings-field settings-tiers">
      <legend>{legend}</legend>
      <div className="settings-tier-list">
        {BUDGET_TIERS.map((tier) => (
          <label key={tier} className="settings-tier" data-active={value === tier}>
            <input
              type="radio"
              name={name}
              value={tier}
              checked={value === tier}
              onChange={() => onChange(tier)}
            />
            <span className="settings-tier-name">{labels[tier]}</span>
            <span className="settings-tier-value">{describe(tier)}</span>
          </label>
        ))}
      </div>
      <p className="settings-hint">{hint}</p>
    </fieldset>
  )
}

/**
 * AI 配置面板：选择服务商 → 填 API Key → 选模型 → 测试连接 → 保存。
 *
 * 模型列表由两部分合并而成：内置目录快照（规格，来自 models.dev，构建期裁剪）
 * 与厂商 `/models` 的实时返回（可用性）。思考档位与预算档位的合法区间
 * 全部由目录驱动，不在组件里硬编码。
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
  const [liveIds, setLiveIds] = useState<string[] | null>(null)
  const [liveCheckedAt, setLiveCheckedAt] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<Feedback>({
    kind: 'idle',
    message: storageHint(settings.anonymous),
  })

  const catalogId = getCatalogId(draft.providerId)
  const provider = getProvider(draft.providerId)
  const providerName = provider?.name ?? draft.providerId
  const defaultBaseUrl = provider?.baseUrl ?? ''

  const options = useMemo(() => mergeModelOptions({
    catalogId,
    liveIds,
    selectedId: draft.model,
  }), [catalogId, liveIds, draft.model])

  const spec = useMemo(
    () => resolveModelSpec(catalogId, draft.model),
    [catalogId, draft.model],
  )
  const reasoningChoices = useMemo(() => listReasoningChoices(spec), [spec])
  const budgetBounds = useMemo(() => contextBudgetBounds(spec), [spec])
  // 目录说「支持档位」不等于厂商接受我们发的那几个字段：没有适配表就不给控件
  const reasoningAdjustable = reasoningChoices.length > 0 && hasReasoningWire(draft.providerId)

  const selectedOption = options.find((option) => option.id === draft.model)
  const selectedUnavailable = selectedOption?.available === false
  const canSave = draft.apiKey.trim() !== '' && draft.model !== ''
  const availableCount = options.filter((option) => option.available !== false).length

  const applyLiveIds = useCallback((
    providerId: string,
    ids: string[],
    anonymous: boolean,
  ) => {
    const checkedAt = new Date().toISOString()

    setLiveIds(ids)
    setLiveCheckedAt(checkedAt)
    writeLiveCache(anonymous, {
      ...readLiveCache(anonymous),
      [providerId]: { ids, checkedAt },
    })
  }, [])

  const update = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setFeedback({ kind: 'idle', message: '记得点击「保存配置」使其生效。' })
  }

  // 切换服务商：模型落到该服务商目录的首项，思考档位与预算一并重置——
  // 它们是按上一个模型的规格调的，带过来只会越界。
  const handleProviderChange = (providerId: string) => {
    const nextProvider = getProvider(providerId)

    if (nextProvider === undefined) {
      return
    }

    const cached = readLiveCache(draft.anonymous)[nextProvider.id]
    const nextOptions = mergeModelOptions({
      catalogId: nextProvider.catalogId,
      liveIds: cached?.ids ?? null,
      selectedId: '',
    })

    setLiveIds(cached?.ids ?? null)
    setLiveCheckedAt(cached?.checkedAt ?? null)
    setDraft((current) => ({
      ...current,
      providerId: nextProvider.id,
      model: nextOptions[0]?.id ?? '',
      baseUrl: '',
      reasoningEffort: '',
      maxTokensTier: 'auto',
      contextBudgetTier: 'auto',
    }))
    setFeedback({ kind: 'idle', message: '已切换服务商，模型与参数已重置为默认值。' })
  }

  const runTest = useCallback(async (config: AIConfig): Promise<ConnectionTestResult> => {
    const result = await testConnection(config)

    // 拉取失败时不清空已有列表：一次网络抖动不该让下拉变成空的
    if (result.ok && result.models !== undefined) {
      applyLiveIds(config.providerId, result.models, config.anonymous)
    }

    return result
  }, [applyLiveIds])

  // 挂载时用已保存的 Key 静默拉一次：新模型上线后不必等用户点按钮就能出现在下拉里。
  // 只跑一次，且只用保存时的服务商——草稿里的服务商改动不该拿旧 Key 去试。
  const autoRefreshed = useRef(false)

  useEffect(() => {
    if (autoRefreshed.current) {
      return
    }

    autoRefreshed.current = true

    if (settings.apiKey.trim() === '') {
      return
    }

    let cancelled = false

    // 这里直接调 testConnection 而不是 runTest：后者会在调用链里同步触发 setState，
    // 而 effect 体内只应发起订阅/请求，状态更新留给回调。
    void testConnection(settings)
      .then((result) => {
        if (cancelled || !result.ok || result.models === undefined) {
          return
        }

        applyLiveIds(settings.providerId, result.models, settings.anonymous)
      })
      .catch(() => {
        // 静默失败：保留缓存列表，界面上不打扰用户
      })

    return () => {
      cancelled = true
    }
  }, [settings, applyLiveIds])

  const handleTest = async () => {
    setTesting(true)
    setFeedback({ kind: 'idle', message: '正在测试连接…' })

    const result = await runTest(toConfig(draft))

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
      const config = toConfig(draft)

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
    setLiveIds(null)
    setLiveCheckedAt(null)
    setFeedback({
      kind: 'success',
      message: '已清除 AI 配置。提交记录、分析历史与账号绑定仍保留在本机，如需一并删除请用「数据备份」面板的「清除全部本地数据」。',
    })
  }

  const catalogGeneratedAt = getCatalog().generatedAt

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

        {provider?.browserDirect === false && draft.baseUrl.trim() === '' && (
          <p className="settings-note" data-kind="warning">
            实测该服务商的对话接口不允许浏览器跨域：这里可以测试连接、可以列出模型，但生成分析必然失败。
            要使用它，请把 Base URL 指向自建代理，并把代理域名加入 CSP 白名单。
          </p>
        )}

        <div className="settings-field">
          <label htmlFor={`${titleId}-model`}>模型</label>
          <select
            id={`${titleId}-model`}
            value={draft.model}
            onChange={(event) => update({ model: event.target.value })}
          >
            {options.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
          <p className="settings-hint">
            {`上游可用列表：${formatCheckedAt(liveCheckedAt)}。`}
            {liveIds === null
              ? '当前展示内置目录，测试连接后按账号实际可用模型刷新。'
              : `共 ${availableCount} 个可选。`}
            {catalogGeneratedAt !== ''
              ? ` 规格来自 models.dev，快照生成于 ${formatCheckedAt(catalogGeneratedAt)}。`
              : ''}
          </p>
          {!spec.known && (
            <p className="settings-note" data-kind="warning">
              目录里还没有这个模型的规格（多半是刚发布），下列上限是保守默认值；模型规格会在下一次目录更新后自动补全。
            </p>
          )}
          {selectedUnavailable && (
            <p className="settings-note" data-kind="warning">
              上游 /models 没有返回这个模型：它可能已下线，或当前 Key 无权访问。保存后调用大概率会失败。
            </p>
          )}
        </div>

        {reasoningAdjustable && (
          <div className="settings-field">
            <label htmlFor={`${titleId}-reasoning`}>思考强度</label>
            <select
              id={`${titleId}-reasoning`}
              value={draft.reasoningEffort}
              onChange={(event) => update({ reasoningEffort: event.target.value })}
            >
              <option value="">跟随厂商默认</option>
              {reasoningChoices.map((choice) => (
                <option key={choice} value={choice}>{reasoningChoiceLabel(choice)}</option>
              ))}
            </select>
            <p className="settings-hint">
              档位由该模型在目录里声明的能力决定。档位越高，推理 token 按输出计费，成本与延迟都会上升。
              {!REASONING_WIRE_VERIFIED && ' 请求字段名尚未用真实 Key 验证，若调用报 400 请先改回「跟随厂商默认」。'}
            </p>
          </div>
        )}

        {reasoningChoices.length > 0 && !reasoningAdjustable && (
          <p className="settings-hint">
            该模型在目录里声明了推理档位，但本项目尚未适配该服务商的请求字段，因此暂不提供「思考强度」调节，避免发出无效参数。
          </p>
        )}

        <TierGroup
          legend="上下文预算"
          name={`${titleId}-budget`}
          value={draft.contextBudgetTier}
          labels={CONTEXT_TIER_LABELS}
          describe={(tier) => `约 ${formatTokenCount(contextBudgetForTier(spec, tier))}`}
          hint={`该模型上下文 ${formatTokenCount(spec.contextLimit)}、输出上限 ${formatTokenCount(spec.outputLimit)}，因此输入侧最多 ${formatTokenCount(budgetBounds.max)}。档位按可用窗口的比例推导，换模型后自动跟随；调低会让题单展开得更少，从而降低每轮固定成本。`}
          onChange={(tier) => update({ contextBudgetTier: tier })}
        />

        <TierGroup
          legend="输出上限"
          name={`${titleId}-max-tokens`}
          value={draft.maxTokensTier}
          labels={OUTPUT_TIER_LABELS}
          describe={(tier) => {
            const tokens = maxTokensForTier(spec, tier)

            return tokens === undefined ? '不发送' : `${formatTokenCount(tokens)}`
          }}
          hint={`「跟随厂商默认」不会发送 max_tokens；选定档位后按该模型输出上限 ${formatTokenCount(spec.outputLimit)} 的比例发送。`}
          onChange={(tier) => update({ maxTokensTier: tier })}
        />

        <label className="settings-checkbox">
          <input
            type="checkbox"
            checked={draft.anonymous}
            onChange={(event) => update({ anonymous: event.target.checked })}
          />
          <span>不保存 Key（关闭浏览器后自动清除配置）</span>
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

      <div className="settings-extra">
        <PrivacyNote />
        <button
          type="button"
          className="settings-secondary"
          onClick={() => {
            resetOnboardingDismissed()
            setFeedback({
              kind: 'success',
              message: '新手引导已重新打开；本机已有数据时它不会显示，可先清空数据再查看。',
            })
          }}
        >
          重新显示新手引导
        </button>
      </div>
    </section>
  )
}

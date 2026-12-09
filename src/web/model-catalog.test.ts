import { describe, expect, it } from 'vitest'
import {
  BUDGET_TIERS,
  FALLBACK_CONTEXT_LIMIT,
  FALLBACK_OUTPUT_LIMIT,
  REASONING_OFF,
  contextBudgetBounds,
  contextBudgetForTier,
  getCatalog,
  getCatalogModels,
  isBudgetTier,
  listReasoningChoices,
  maxTokensForTier,
  mergeModelOptions,
  reasoningChoiceLabel,
  resolveModelSpec,
} from './model-catalog'
import { AI_PROVIDERS } from './ai-providers'

const DEEPSEEK = 'deepseek'
const ZHIPU = 'zhipuai'

describe('内置快照', () => {
  it('覆盖 AI_PROVIDERS 里注册的每个服务商', () => {
    for (const provider of AI_PROVIDERS) {
      expect(getCatalogModels(provider.catalogId).length).toBeGreaterThan(0)
    }
  })

  it('每个模型都有可用的上下文与输出上限', () => {
    for (const provider of AI_PROVIDERS) {
      for (const model of getCatalogModels(provider.catalogId)) {
        expect(model.contextLimit).toBeGreaterThan(0)
        expect(model.outputLimit).toBeGreaterThan(0)
        expect(model.outputLimit).toBeLessThanOrEqual(model.contextLimit)
      }
    }
  })

  it('目录里已经不存在项目原先硬编码的过期模型', () => {
    const deepseekIds = getCatalogModels(DEEPSEEK).map((model) => model.id)

    expect(deepseekIds).not.toContain('deepseek-chat')
    expect(deepseekIds).not.toContain('deepseek-reasoner')
  })

  it('标注了来源与生成时间', () => {
    const catalog = getCatalog()

    expect(catalog.source).toBe('https://models.dev/api.json')
    expect(catalog.generatedAt).not.toBe('')
  })
})

describe('resolveModelSpec', () => {
  it('目录命中的模型带完整规格', () => {
    const spec = resolveModelSpec(DEEPSEEK, 'deepseek-v4-pro')

    expect(spec.known).toBe(true)
    expect(spec.contextLimit).toBeGreaterThan(0)
    expect(spec.reasoning).toBe(true)
  })

  it('目录未命中的模型退回保守默认，且不暴露推理控制项', () => {
    const spec = resolveModelSpec(DEEPSEEK, 'brand-new-model')

    expect(spec.known).toBe(false)
    expect(spec.contextLimit).toBe(FALLBACK_CONTEXT_LIMIT)
    expect(spec.outputLimit).toBe(FALLBACK_OUTPUT_LIMIT)
    expect(spec.reasoning).toBe(false)
    expect(listReasoningChoices(spec)).toStrictEqual([])
  })

  it('未知服务商同样返回保守默认而不是抛错', () => {
    expect(resolveModelSpec('nonexistent', 'whatever').known).toBe(false)
  })
})

describe('listReasoningChoices', () => {
  it('toggle + effort 时同时给出关闭与各档位', () => {
    const spec = resolveModelSpec(DEEPSEEK, 'deepseek-v4-pro')

    expect(listReasoningChoices(spec)).toStrictEqual([
      REASONING_OFF,
      'low',
      'high',
      'max',
    ])
  })

  it('档位来自目录，不做统一化处理', () => {
    const ids = getCatalogModels(ZHIPU).map((model) => model.id)
    const allChoices = new Set<string>()

    for (const id of ids) {
      for (const choice of listReasoningChoices(resolveModelSpec(ZHIPU, id))) {
        allChoices.add(choice)
      }
    }

    // 目录里没有 medium，说明档位确实是按模型取的，不是硬编码的通用三档
    expect(allChoices.has('low')).toBe(true)
    expect(allChoices.has('max')).toBe(true)
  })

  it('不支持推理的模型返回空数组', () => {
    expect(listReasoningChoices(resolveModelSpec(DEEPSEEK, 'unknown'))).toStrictEqual([])
  })
})

describe('reasoningChoiceLabel', () => {
  it('关闭与已知档位给中文标签，未知档位原样透出', () => {
    expect(reasoningChoiceLabel(REASONING_OFF)).toBe('关闭推理')
    expect(reasoningChoiceLabel('high')).toBe('高（high）')
    expect(reasoningChoiceLabel('ultra')).toBe('ultra')
  })
})

describe('上下文预算与输出上限', () => {
  const spec = resolveModelSpec(DEEPSEEK, 'deepseek-v4-pro')
  /** 用固定的大窗口断言比例，避免依赖目录里某个模型的具体数值 */
  const wide = { ...spec, contextLimit: 1_000_000, outputLimit: 100_000 }

  it('输入侧上限 = 上下文窗口 − 输出上限', () => {
    const bounds = contextBudgetBounds(spec)

    expect(bounds.max).toBe(spec.contextLimit - spec.outputLimit)
    expect(bounds.min).toBeLessThanOrEqual(bounds.max)
    expect(bounds.default).toBe(Math.floor(bounds.max / 2))
  })

  it('auto 档位等于默认推导', () => {
    expect(contextBudgetForTier(spec)).toBe(contextBudgetBounds(spec).default)
    expect(contextBudgetForTier(spec, 'auto')).toBe(contextBudgetBounds(spec).default)
  })

  it('档位按可用窗口的比例递增，且 full 恰好等于上限', () => {
    const bounds = contextBudgetBounds(wide)

    expect(contextBudgetForTier(wide, 'low')).toBe(Math.floor(bounds.max * 0.25))
    expect(contextBudgetForTier(wide, 'balanced')).toBe(Math.floor(bounds.max * 0.5))
    expect(contextBudgetForTier(wide, 'full')).toBe(bounds.max)
  })

  it('极小窗口下所有档位都收敛在合法区间内', () => {
    const tiny = { ...spec, contextLimit: 4096, outputLimit: 2048 }
    const bounds = contextBudgetBounds(tiny)

    for (const tier of BUDGET_TIERS) {
      const value = contextBudgetForTier(tiny, tier)

      expect(value).toBeGreaterThanOrEqual(bounds.min)
      expect(value).toBeLessThanOrEqual(bounds.max)
    }
  })

  it('输出上限标成与窗口相同的模型，预算仍为正而不是 0', () => {
    // 目录里有一批模型把 outputLimit 标成等于 contextLimit。
    // 直接用 ctx − out 会得到 0，而 0 在下游被当成「没有预算约束」——
    // 结果这些模型反而既不裁剪提交记录也不收紧题单展开。
    const degenerate = { ...spec, contextLimit: 1_000_000, outputLimit: 1_000_000 }
    const bounds = contextBudgetBounds(degenerate)

    expect(bounds.max).toBe(500_000)
    expect(bounds.default).toBe(250_000)
    expect(contextBudgetForTier(degenerate, 'full')).toBe(500_000)
  })

  it('auto 档位不返回输出上限（请求体不发 max_tokens）', () => {
    expect(maxTokensForTier(spec)).toBeUndefined()
    expect(maxTokensForTier(spec, 'auto')).toBeUndefined()
  })

  it('输出档位按模型上限比例取值，且 full 等于上限', () => {
    expect(maxTokensForTier(wide, 'low')).toBe(Math.floor(wide.outputLimit * 0.25))
    expect(maxTokensForTier(wide, 'balanced')).toBe(Math.floor(wide.outputLimit * 0.5))
    expect(maxTokensForTier(wide, 'full')).toBe(wide.outputLimit)
  })

  it('isBudgetTier 只认目录定义的档位', () => {
    expect(isBudgetTier('auto')).toBe(true)
    expect(isBudgetTier('full')).toBe(true)
    expect(isBudgetTier('turbo')).toBe(false)
    expect(isBudgetTier(200_000)).toBe(false)
    expect(isBudgetTier(undefined)).toBe(false)
  })
})

describe('mergeModelOptions', () => {
  it('尚未拉取 live 列表时退化为纯目录', () => {
    const options = mergeModelOptions({
      catalogId: DEEPSEEK,
      liveIds: null,
      selectedId: '',
    })

    expect(options.map((option) => option.id))
      .toStrictEqual(getCatalogModels(DEEPSEEK).map((model) => model.id))
    expect(options.every((option) => option.available === null)).toBe(true)
  })

  it('live ∩ 目录：带完整规格且标记可用', () => {
    const options = mergeModelOptions({
      catalogId: DEEPSEEK,
      liveIds: ['deepseek-v4-pro'],
      selectedId: '',
    })

    expect(options).toHaveLength(1)
    expect(options[0].spec.known).toBe(true)
    expect(options[0].available).toBe(true)
  })

  it('live − 目录：保留并标「规格未知」', () => {
    const options = mergeModelOptions({
      catalogId: DEEPSEEK,
      liveIds: ['deepseek-v5-ultra'],
      selectedId: '',
    })

    expect(options).toHaveLength(1)
    expect(options[0].spec.known).toBe(false)
    expect(options[0].label).toContain('规格未知')
  })

  it('目录 − live：不展示', () => {
    const options = mergeModelOptions({
      catalogId: DEEPSEEK,
      liveIds: ['deepseek-v4-pro'],
      selectedId: '',
    })

    expect(options.map((option) => option.id)).not.toContain('deepseek-flash')
  })

  it('已选但不在 live 里：保留并标记不可用，不静默重置', () => {
    const options = mergeModelOptions({
      catalogId: DEEPSEEK,
      liveIds: ['deepseek-v4-pro'],
      selectedId: 'deepseek-flash',
    })

    const selected = options.find((option) => option.id === 'deepseek-flash')

    expect(selected).toBeDefined()
    expect(selected?.available).toBe(false)
  })

  it('弃用模型在标签上标出', () => {
    const options = mergeModelOptions({
      catalogId: DEEPSEEK,
      liveIds: ['deepseek-v4-flash'],
      selectedId: '',
    })

    expect(options[0].label).toContain('已弃用')
  })
})

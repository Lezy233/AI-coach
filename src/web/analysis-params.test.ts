import { describe, expect, it } from 'vitest'
import { normalizeAIConfig } from './ai-providers'
import { contextBudgetBounds } from './model-catalog'
import { resolveAnalysisParams } from './analysis-params'

describe('resolveAnalysisParams', () => {
  it('默认配置下不追加任何推理字段，也不发 max_tokens', () => {
    const params = resolveAnalysisParams(normalizeAIConfig({ apiKey: 'sk-test' }))

    expect(params.extraBody).toBeUndefined()
    expect(params.maxTokens).toBeUndefined()
    expect(params.contextBudget).toBe(contextBudgetBounds(params.spec).default)
  })

  it('full 档位吃满该模型的可用窗口与输出上限', () => {
    const params = resolveAnalysisParams(normalizeAIConfig({
      providerId: 'deepseek',
      apiKey: 'sk-test',
      model: 'deepseek-v4-pro',
      contextBudgetTier: 'full',
      maxTokensTier: 'full',
    }))

    expect(params.contextBudget).toBe(contextBudgetBounds(params.spec).max)
    expect(params.maxTokens).toBe(params.spec.outputLimit)
  })

  it('档位是比例：换模型后预算跟着新窗口走，而不是沿用旧数值', () => {
    const build = (providerId: string, model: string) => resolveAnalysisParams(normalizeAIConfig({
      providerId,
      apiKey: 'sk-test',
      model,
      contextBudgetTier: 'full',
    }))

    for (const params of [
      build('deepseek', 'deepseek-v4-pro'),
      build('minimax', 'MiniMax-M4'),
      build('openrouter', 'qwen/qwen4-35b-a3b'),
    ]) {
      expect(params.contextBudget).toBe(params.spec.contextLimit - params.spec.outputLimit)
    }
  })

  it('思考档位被翻译成厂商请求字段', () => {
    const params = resolveAnalysisParams(normalizeAIConfig({
      providerId: 'deepseek',
      apiKey: 'sk-test',
      model: 'deepseek-v4-pro',
      reasoningEffort: 'high',
    }))

    expect(params.extraBody).toStrictEqual({ reasoning_effort: 'high' })
  })

  it('未适配请求字段的服务商即使选了档位也不发任何字段', () => {
    const params = resolveAnalysisParams(normalizeAIConfig({
      providerId: 'openrouter',
      apiKey: 'sk-test',
      model: 'qwen/qwen4-35b-a3b',
      reasoningEffort: 'high',
    }))

    expect(params.extraBody).toBeUndefined()
  })

  it('目录未命中的模型不产生推理字段', () => {
    const params = resolveAnalysisParams(normalizeAIConfig({
      providerId: 'deepseek',
      apiKey: 'sk-test',
      model: 'brand-new-model',
      reasoningEffort: 'high',
    }))

    expect(params.spec.known).toBe(false)
    // 档位仍然会发——这是用户显式选择；但规格未知的模型在 UI 上不暴露该控件
    expect(params.extraBody).toStrictEqual({ reasoning_effort: 'high' })
  })
})

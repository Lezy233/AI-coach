import { describe, expect, it } from 'vitest'
import { REASONING_OFF } from './model-catalog'
import { buildReasoningBody } from './reasoning-wire'

describe('buildReasoningBody', () => {
  it('未选择档位时什么都不发', () => {
    expect(buildReasoningBody('deepseek', undefined)).toBeUndefined()
    expect(buildReasoningBody('deepseek', '')).toBeUndefined()
    expect(buildReasoningBody('deepseek', '   ')).toBeUndefined()
  })

  it('没有适配表的服务商不发任何字段', () => {
    expect(buildReasoningBody('unknown-provider', 'high')).toBeUndefined()
  })

  it('effort 档位映射到 reasoning_effort', () => {
    expect(buildReasoningBody('deepseek', 'high')).toStrictEqual({
      reasoning_effort: 'high',
    })
    expect(buildReasoningBody('zhipu', 'max')).toStrictEqual({
      reasoning_effort: 'max',
    })
  })

  it('关闭推理映射到 thinking.disabled', () => {
    expect(buildReasoningBody('deepseek', REASONING_OFF)).toStrictEqual({
      thinking: { type: 'disabled' },
    })
  })
})

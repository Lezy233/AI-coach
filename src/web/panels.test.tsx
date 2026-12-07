// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import App from './App'
import { KnowledgePanel } from './KnowledgePanel'
import { PromptInspectorPanel } from './PromptInspectorPanel'
import { SettingsPanel } from './SettingsPanel'
import { SettingsProvider } from './SettingsProvider'
import { SettingsContext } from './Settings'
import { AI_PROVIDERS, normalizeAIConfig } from './ai-providers'
import { KB_VERSION, knowledgeBase } from '../kb'

/**
 * 面板冒烟测试：只做静态渲染（不跑 effect、不碰 IndexedDB），
 * 目的是证明组件挂载路径上没有 render 期异常，且只读约束不被破坏。
 */
describe('知识库面板', () => {
	it('渲染版本号、技巧与题单，且没有编辑控件', () => {
		const html = renderToStaticMarkup(<KnowledgePanel />)
		const [firstTip] = knowledgeBase.tips
		const [firstPack] = knowledgeBase.packs

		expect(html).toContain(KB_VERSION.slice(0, 8))
		expect(html).toContain(firstTip.title)
		expect(html).toContain(firstPack.name)
		expect(html).toContain(`${firstPack.problems.length} 题`)
		// 题单摘要与 prompt 注入的是同一份派生数据，面板上也要能看到
		expect(html).toContain('难度中位')
		expect(html).toContain('知识点：')
		// 只读：没有输入框、没有可编辑区域
		expect(html).not.toContain('<input')
		expect(html).not.toContain('<textarea')
		expect(html).not.toContain('contenteditable')
	})

	it('技巧正文默认收起（hidden），正文按 markdown 块渲染', () => {
		const html = renderToStaticMarkup(<KnowledgePanel />)

		expect(html).toContain('hidden=""')
		// 段落与围栏代码块都被渲染成对应元素，而不是原样吐出 markdown 源文本
		expect(html).toContain('kb-paragraph')
		expect(html).toContain('kb-code')
		expect(html).toContain('std::cin.tie(nullptr)-&gt;sync_with_stdio(false);')
		expect(html).not.toContain('```')
	})
})

describe('Prompt 检查器面板', () => {
  it('首屏渲染加载态，不阻塞页面', () => {
    // 检查器要按当前配置推导注入预算，因此必须在 SettingsProvider 内渲染
    const html = renderToStaticMarkup(
      <SettingsProvider>
        <PromptInspectorPanel />
      </SettingsProvider>,
    )

    expect(html).toContain('Prompt 检查器')
    expect(html).toContain('正在读取本地数据')
  })
})

describe('AI 配置面板', () => {
  it('渲染注册表里的全部服务商与两组语义档位', () => {
    // 直接给 ready=true 的 context：SSR 不跑 effect，走 SettingsProvider 只能拿到加载态
    const html = renderToStaticMarkup(
      <SettingsContext.Provider
        value={{
          settings: normalizeAIConfig({ apiKey: 'sk-test' }),
          ready: true,
          saveConfig: async () => {},
          clearConfig: () => {},
        }}
      >
        <SettingsPanel />
      </SettingsContext.Provider>,
    )

    for (const provider of AI_PROVIDERS) {
      expect(html).toContain(provider.name)
    }

    expect(html).toContain('上下文预算')
    expect(html).toContain('输出上限')
    expect(html).toContain('跟随厂商默认')
    // 两组各四个档位，且是单选框而不是让人手填 token 数的数字框
    expect((html.match(/type="radio"/g) ?? []).length).toBe(8)
    expect(html).not.toContain('type="number"')
  })
})

describe('App 注册', () => {
	it('App 渲染时包含知识库面板与 Prompt 检查器', () => {
		const html = renderToStaticMarkup(<App />)

		expect(html).toContain('教练知识库')
		expect(html).toContain('Prompt 检查器')
		expect(html).toContain(KB_VERSION.slice(0, 8))
	})
})

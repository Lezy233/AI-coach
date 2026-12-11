// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import App from './App'
import { AnalysisPanel } from './AnalysisPanel'
import { ConsultPanel } from './ConsultPanel'
import { KnowledgePanel } from './KnowledgePanel'
import { OnboardingPanel } from './OnboardingPanel'
import { PrivacyNote } from './PrivacyNote'
import { PromptInspectorPanel } from './PromptInspectorPanel'
import { SettingsPanel } from './SettingsPanel'
import { SettingsProvider } from './SettingsProvider'
import { SettingsContext } from './Settings'
import { PAGES } from './routes'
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

	it('扩容清单区渲染加载态，且同样没有编辑控件', () => {
		// 清单由咨询记录派生，SSR 下读不到 IndexedDB，必须停在加载态而不是报错
		const html = renderToStaticMarkup(<KnowledgePanel />)

		expect(html).toContain('扩容清单')
		expect(html).toContain('正在读取咨询记录')
		expect(html).not.toContain('<input')
		expect(html).not.toContain('<textarea')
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

describe('AI 咨询面板', () => {
  it('首屏渲染空态、示例问题与提问输入框，不阻塞页面', () => {
    // 咨询要按当前配置推导注入预算，因此必须在 SettingsProvider 内渲染
    const html = renderToStaticMarkup(
      <SettingsProvider>
        <ConsultPanel />
      </SettingsProvider>,
    )

    expect(html).toContain('AI 咨询')
    expect(html).toContain('还没有咨询记录')
    expect(html).toContain('线段树的基本原理学完了')
    expect(html).toContain('<textarea')
    expect(html).toContain('提问')
  })
})

describe('AI 分析面板', () => {
  it('首屏渲染引用幻觉率区与口径说明，读库期间停在加载态', () => {
    // 引用质量要读 analysisLog / consultLog，SSR 读不到 IndexedDB，必须显示加载态而不是空白或报错
    const html = renderToStaticMarkup(
      <SettingsProvider>
        <AnalysisPanel />
      </SettingsProvider>,
    )

    expect(html).toContain('引用幻觉率')
    expect(html).toContain('被白名单拦下的引用占比')
    expect(html).toContain('正在读取分析记录')
  })
})

describe('隐私告知', () => {
  it('默认收起，但内容覆盖「存什么 / 发给谁 / 发了什么 / 怎么删」四问', () => {
    const html = renderToStaticMarkup(<PrivacyNote />)

    // details 默认不带 open
    expect(html).toContain('<details')
    expect(html).not.toContain('<details open')
    expect(html).toContain('你的数据去了哪里')
    expect(html).toContain('本机存什么')
    expect(html).toContain('发给谁')
    expect(html).toContain('发了什么')
    expect(html).toContain('怎么删')
    // 服务商名单来自注册表，不另抄一份
    for (const provider of AI_PROVIDERS) {
      expect(html).toContain(provider.name)
    }
    // 必须写明伪 ID 脱敏与「不经过中间方」
    expect(html).toContain('伪 ID')
    expect(html).toContain('没有自建服务器')
  })
})

describe('新手引导', () => {
  it('读取本地数据期间不渲染，避免首屏闪烁', () => {
    // SSR 不跑 effect，useLiveQuery 拿不到结果，引导应保持静默
    const html = renderToStaticMarkup(
      <OnboardingPanel onDataChanged={async () => {}} />,
    )

    expect(html).toBe('')
  })
})

describe('App 注册', () => {
	it('默认路由渲染概览与主导航，且未访问的页面不挂载', () => {
		window.location.hash = ''
		const html = renderToStaticMarkup(<App />)

		expect(html).toContain('提交统计')
		expect(html).toContain('训练状态')
		expect(html).toContain('快捷入口')
		expect(html).toContain('aria-label="主导航"')
		for (const page of PAGES) {
			expect(html).toContain(`>${page.label}</a>`)
		}
		// 保活是懒挂载：没走过的页面不进 DOM，Prompt 检查器这类重面板不会白算
		expect(html).not.toContain('教练知识库')
		expect(html).not.toContain('Prompt 检查器')
	})

	it('设置 › 知识库渲染知识库面板与扩容清单', () => {
		window.location.hash = '#/settings/kb'
		const html = renderToStaticMarkup(<App />)

		expect(html).toContain('教练知识库')
		expect(html).toContain('扩容清单')
		expect(html).toContain(KB_VERSION.slice(0, 8))
		expect(html).toContain('aria-label="设置分组"')
	})

	it('咨询路由渲染咨询面板，且当前页在导航上标记 aria-current', () => {
		window.location.hash = '#/consult'
		const html = renderToStaticMarkup(<App />)

		expect(html).toContain('AI 咨询')
		expect(html).toContain('aria-current="page"')
	})

	it('设置 › 诊断渲染 Prompt 检查器', () => {
		window.location.hash = '#/settings/diagnostics'
		const html = renderToStaticMarkup(<App />)

		expect(html).toContain('Prompt 检查器')
		expect(html).toContain('你的数据去了哪里')
	})
})

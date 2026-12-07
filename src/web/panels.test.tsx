// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import App from './App'
import { KnowledgePanel } from './KnowledgePanel'
import { PromptInspectorPanel } from './PromptInspectorPanel'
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
		const html = renderToStaticMarkup(<PromptInspectorPanel />)

		expect(html).toContain('Prompt 检查器')
		expect(html).toContain('正在读取本地数据')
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

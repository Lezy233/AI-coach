// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExtensionDownload } from './ExtensionDownload'

/**
 * 下载入口的挂载测试。
 *
 * 这里必须真跑 effect：入口的核心行为就是「按需拉元数据、成功才给链接」，
 * 用 `renderToStaticMarkup` 只会渲染出空壳，测不到最容易坏的那一步——
 * 打包脚本改了文件名或版本字段，页面会静默退化成不显示按钮。
 */

const VALID = {
  version: '0.2.0',
  zip: 'ai-coach-extension.zip',
  bytes: 9650,
  files: 3,
  builtAt: '2026-12-10T06:57:20.242Z',
  sha256: '7df0e1c190dc3366',
  releaseTag: 'ext-v0.2.0',
  releaseUrl: 'https://github.com/Lezy233/AI-coach/releases/download/ext-v0.2.0/ai-coach-extension.zip',
}

const BASE = 'https://lezy233.github.io/AI-coach/'

let container: HTMLDivElement
let root: Root
/** 记录组件实际请求过的地址，用来断言元数据与 zip 的 URL 拼接 */
let requested: string[]

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  requested = []
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  container.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** 挂载并等 effect 里的 fetch 走完 */
async function mount() {
  await act(async () => {
    root.render(<ExtensionDownload />)
  })
}

function stubFetch(status: number, body: unknown) {
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    requested.push(String(input))

    return Promise.resolve(
      new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
    )
  })
}

describe('扩展下载入口', () => {
  it('主链接指向 Releases 里的包，并给出同源镜像', async () => {
    stubFetch(200, VALID)
    vi.spyOn(document, 'baseURI', 'get').mockReturnValue(BASE)

    await mount()

    const links = container.querySelectorAll('a')

    expect(requested).toEqual([`${BASE}extension/extension-package.json`])
    expect(links[0]?.getAttribute('href')).toBe(VALID.releaseUrl)
    expect(links[0]?.textContent).toBe('下载扩展 v0.2.0（zip，9 KB）')
    // 主链接是跨域的 Releases，镜像必须留在同源，Release 失效时仍能装
    expect(links[1]?.getAttribute('href')).toBe(`${BASE}extension/${VALID.zip}`)
    expect(links[1]?.textContent).toContain('本站镜像')
    // 安装步骤常驻在折叠说明里，不依赖下载成功与否
    expect(container.textContent).toContain('扩展怎么装')
    expect(container.textContent).toContain('ext-v0.2.0')
  })

  it('没有 Releases 地址时只渲染一个同源链接', async () => {
    stubFetch(200, { ...VALID, releaseUrl: null })
    vi.spyOn(document, 'baseURI', 'get').mockReturnValue(BASE)

    await mount()

    const links = container.querySelectorAll('a')

    expect(links).toHaveLength(1)
    expect(links[0]?.getAttribute('href')).toBe(`${BASE}extension/${VALID.zip}`)
  })

  it('元数据缺失时不渲染死链，只说明原因', async () => {
    stubFetch(404, 'not found')

    await mount()

    expect(container.querySelector('a')).toBeNull()
    expect(container.textContent).toContain('这份构建没有附带扩展包')
  })

  it('元数据结构不合规时同样按缺失处理', async () => {
    stubFetch(200, { ...VALID, zip: '../x.zip' })

    await mount()

    expect(container.querySelector('a')).toBeNull()
    expect(container.textContent).toContain('这份构建没有附带扩展包')
  })
})

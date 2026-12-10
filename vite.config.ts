import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// https://vite.dev/config/

/**
 * 页面自身会主动发起的跨域请求（除 AI 服务商外）。
 * 只列站点真正用到的：账号校验与提交同步目前只有 Codeforces 与 AtCoder（经 kenkoooo）。
 * 洛谷走浏览器扩展，不在页面内跨域；QOJ 与牛客同理。
 */
const OJ_CONNECT_ORIGINS = [
	'https://codeforces.com',
	'https://kenkoooo.com',
]

/** 账号卡片会直接渲染 Codeforces 头像 */
const IMG_ORIGINS = ['https://userpic.codeforces.org']

type ProviderEntry = { baseUrl: string }

/** 服务商白名单的唯一数据源仍是 providers.json，避免这里再抄一份域名清单 */
function providerOrigins(): string[] {
	const raw = readFileSync(new URL('./src/web/providers.json', import.meta.url), 'utf8')
	const providers = JSON.parse(raw) as ProviderEntry[]

	return providers.map((provider) => new URL(provider.baseUrl).origin)
}

/**
 * 额外的 connect-src 来源，用于自建代理等自定义 Base URL。
 * 例如：`CSP_EXTRA_CONNECT=https://my-proxy.example.com pnpm build`
 */
function extraConnectOrigins(): string[] {
	return (process.env.CSP_EXTRA_CONNECT ?? '')
		.split(',')
		.map((origin) => origin.trim())
		.filter((origin) => origin !== '')
}

function contentSecurityPolicy(): string {
	const connect = [
		...new Set([...providerOrigins(), ...OJ_CONNECT_ORIGINS, ...extraConnectOrigins()]),
	]

	return [
		"default-src 'self'",
		// 构建产物没有内联脚本；一旦出现内联脚本，应当先怀疑依赖被投毒，而不是放宽这条
		"script-src 'self'",
		// 第三方组件（活动日历）会写 style 属性，放宽 style 不等于放宽脚本
		"style-src 'self' 'unsafe-inline'",
		`img-src 'self' data: ${IMG_ORIGINS.join(' ')}`,
		`connect-src 'self' ${connect.join(' ')}`,
		"object-src 'none'",
		"base-uri 'self'",
		"form-action 'self'",
	].join('; ')
}

/**
 * 注入 CSP meta。
 *
 * 只在构建期生效：开发服务器需要 HMR 的 websocket 与任意本地请求，
 * 把策略带进 dev 只会制造与生产不一致的假象。
 *
 * 静态站设不了响应头，`<meta http-equiv>` 是唯一可用的手段；
 * 它管不到 `frame-ancestors` 等只能由响应头下达的指令，但足以挡住
 * 「依赖被投毒后把 API Key 发到陌生域名」这类最坏情况。
 */
function cspPlugin(): Plugin {
	return {
		name: 'ai-coach-csp',
		apply: 'build',
		transformIndexHtml(html) {
			const meta = `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy()}" />`
			const charset = '<meta charset="UTF-8" />'

			// 优先插在 charset 之后（保持 charset 尽量靠前），锚点不存在时退回 <head>
			if (html.includes(charset)) {
				return html.replace(charset, `${charset}\n    ${meta}`)
			}

			return html.replace('<head>', `<head>\n    ${meta}`)
		},
	}
}

export default defineConfig({
	base: './',
	plugins: [react(), cspPlugin()],
})

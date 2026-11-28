export type AIProviderId = 'deepseek' | 'zhipu'

export type AIModel = {
	id: string
	name: string
}

export type AIProvider = {
	id: AIProviderId
	name: string
	baseUrl: string
	models: AIModel[]
	note?: string
}

export type AIConfig = {
	providerId: AIProviderId
	apiKey: string
	model: string
	/** 留空表示使用厂商默认地址；填代理地址可绕开浏览器 CORS 限制 */
	baseUrl?: string
	/** 匿名模式：配置只写入 sessionStorage，关闭浏览器即清除 */
	anonymous: boolean
}

export const AI_PROVIDERS: AIProvider[] = [
	{
		id: 'deepseek',
		name: 'DeepSeek',
		baseUrl: 'https://api.deepseek.com',
		models: [
			{ id: 'deepseek-chat', name: 'DeepSeek Chat' },
			{ id: 'deepseek-reasoner', name: 'DeepSeek Reasoner' },
		],
	},
	{
		id: 'zhipu',
		name: '智谱 GLM',
		baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
		models: [
			{ id: 'glm-4-flash', name: 'GLM-4-Flash（免费）' },
			{ id: 'glm-4-flash-250414', name: 'GLM-4-Flash-250414（免费）' },
			{ id: 'glm-4.7-flash', name: 'GLM-4.7-Flash（免费）' },
			{ id: 'glm-4.6', name: 'GLM-4.6' },
			{ id: 'glm-4.7', name: 'GLM-4.7' },
		],
		note: '智谱的对话接口不接受浏览器跨域请求，直连时测试连接可用，但生成分析会失败；需要把 Base URL 指向自建代理。',
	},
]

export const DEFAULT_PROVIDER_ID: AIProviderId = 'deepseek'

export const DEFAULT_ANONYMOUS = true

const STORAGE_KEY = 'ai-coach:ai-config'
const LEGACY_STORAGE_KEYS = ['apiKey', 'model']
const CIPHER_VERSION = 'v1'
const CIPHER_SECRET = 'ai-coach:local-config:v1'
const CIPHER_SALT = 'ai-coach:salt'

export function getProvider(providerId: string): AIProvider | undefined {
	return AI_PROVIDERS.find((provider) => provider.id === providerId)
}

export function getModels(providerId: string): AIModel[] {
	return getProvider(providerId)?.models ?? []
}

export function resolveBaseUrl(config: AIConfig): string {
	const custom = config.baseUrl?.trim()

	if (custom !== undefined && custom !== '') {
		return custom.replace(/\/$/, '')
	}

	return getProvider(config.providerId)?.baseUrl ?? ''
}

export function normalizeAIConfig(input: Partial<AIConfig>): AIConfig {
	const provider = getProvider(input.providerId ?? DEFAULT_PROVIDER_ID) ??
		getProvider(DEFAULT_PROVIDER_ID)!
	const modelList = provider.models
	const requestedModel = input.model?.trim() ?? ''
	const model = requestedModel !== ''
		? requestedModel
		: modelList[0]?.id ?? ''
	const baseUrl = input.baseUrl?.trim() ?? ''

	const config: AIConfig = {
		providerId: provider.id,
		apiKey: input.apiKey?.trim() ?? '',
		model,
		anonymous: input.anonymous ?? DEFAULT_ANONYMOUS,
	}

	if (baseUrl !== '') {
		config.baseUrl = baseUrl
	}

	return config
}

export function maskApiKey(apiKey: string): string {
	const trimmed = apiKey.trim()

	if (trimmed === '') {
		return '未配置'
	}

	if (trimmed.length <= 8) {
		return '*'.repeat(trimmed.length)
	}

	return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`
}

// ---------------------------------------------------------------------------
// 加密存储
// ---------------------------------------------------------------------------

function getStorage(kind: 'session' | 'local'): Storage | undefined {
	const storage = kind === 'session'
		? globalThis.sessionStorage
		: globalThis.localStorage

	return storage ?? undefined
}

function toBase64(bytes: Uint8Array): string {
	let binary = ''

	for (const byte of bytes) {
		binary += String.fromCharCode(byte)
	}

	return btoa(binary)
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
	const binary = atob(text)
	const bytes = new Uint8Array(new ArrayBuffer(binary.length))

	for (let index = 0; index < binary.length; index += 1) {
		bytes[index] = binary.charCodeAt(index)
	}

	return bytes
}

async function deriveCipherKey(): Promise<CryptoKey> {
	// 用固定口令派生出 AES 密钥：目的是避免明文出现在存储里，
	// 不是真正的机密保护——前端代码本身对使用者可见。
	const subtle = globalThis.crypto.subtle
	const material = new TextEncoder().encode(`${CIPHER_SECRET}:${CIPHER_SALT}`)
	const digest = await subtle.digest('SHA-256', material)

	return subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, [
		'encrypt',
		'decrypt',
	])
}

/**
 * 加密配置。没有 crypto.subtle（非安全上下文）时退回 base64 编码，
 * 并带上 `plain.` 前缀，读取时仍能识别。
 */
export async function encryptConfig(config: AIConfig): Promise<string> {
	const json = JSON.stringify(normalizeAIConfig(config))
	const subtle = globalThis.crypto?.subtle

	if (subtle === undefined) {
		return `plain.${toBase64(new TextEncoder().encode(json))}`
	}

	const key = await deriveCipherKey()
	const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
	const cipher = await subtle.encrypt(
		{ name: 'AES-GCM', iv },
		key,
		new TextEncoder().encode(json),
	)

	return `${CIPHER_VERSION}.${toBase64(iv)}.${toBase64(new Uint8Array(cipher))}`
}

export async function decryptConfig(payload: string): Promise<AIConfig | null> {
	try {
		let json: string

		if (payload.startsWith('plain.')) {
			json = new TextDecoder().decode(fromBase64(payload.slice('plain.'.length)))
		} else {
			const [version, ivPart, dataPart] = payload.split('.')

			if (version !== CIPHER_VERSION || ivPart === undefined || dataPart === undefined) {
				return null
			}

			const subtle = globalThis.crypto.subtle
			const key = await deriveCipherKey()
			const plain = await subtle.decrypt(
				{ name: 'AES-GCM', iv: fromBase64(ivPart) },
				key,
				fromBase64(dataPart),
			)
			json = new TextDecoder().decode(plain)
		}

		return normalizeAIConfig(JSON.parse(json) as Partial<AIConfig>)
	} catch {
		return null
	}
}

function clearLegacyKeys(): void {
	for (const key of LEGACY_STORAGE_KEYS) {
		getStorage('local')?.removeItem(key)
	}
}

export function clearAIConfig(): void {
	getStorage('session')?.removeItem(STORAGE_KEY)
	getStorage('local')?.removeItem(STORAGE_KEY)
	clearLegacyKeys()
}

/**
 * 读取配置：匿名模式写 sessionStorage，关闭浏览器即清除；
 * 非匿名模式写 localStorage 持久保存。两者都只存密文。
 */
export async function loadAIConfig(): Promise<AIConfig> {
	clearLegacyKeys()

	const sessionRaw = getStorage('session')?.getItem(STORAGE_KEY)
	const localRaw = getStorage('local')?.getItem(STORAGE_KEY)
	const raw = sessionRaw ?? localRaw

	if (raw === null || raw === undefined) {
		return normalizeAIConfig({})
	}

	const config = await decryptConfig(raw)

	if (config === null) {
		// 旧版明文或密钥不匹配的残留，直接清掉
		clearAIConfig()
		return normalizeAIConfig({})
	}

	return normalizeAIConfig({
		...config,
		anonymous: sessionRaw !== null && sessionRaw !== undefined,
	})
}

export async function saveAIConfig(config: AIConfig): Promise<void> {
	const normalized = normalizeAIConfig(config)
	const payload = await encryptConfig(normalized)
	const target = normalized.anonymous ? getStorage('session') : getStorage('local')
	const other = normalized.anonymous ? getStorage('local') : getStorage('session')

	other?.removeItem(STORAGE_KEY)
	target?.setItem(STORAGE_KEY, payload)
	clearLegacyKeys()
}

// ---------------------------------------------------------------------------
// 连通性测试
// ---------------------------------------------------------------------------

export type ConnectionTestResult = {
	ok: boolean
	latencyMs: number
	message: string
}

function authHeaders(apiKey: string): Record<string, string> {
	const headers: Record<string, string> = {}

	if (apiKey !== '') {
		headers.Authorization = `Bearer ${apiKey}`
	}

	return headers
}

async function readErrorMessage(response: Response): Promise<string> {
	const text = await response.text().catch(() => '')
	let detail = text.slice(0, 200)

	try {
		const body = JSON.parse(text) as unknown

		if (typeof body === 'object' && body !== null) {
			const record = body as Record<string, unknown>
			const error = record.error

			if (typeof error === 'object' && error !== null) {
				const message = (error as Record<string, unknown>).message
				if (typeof message === 'string' && message !== '') {
					detail = message
				}
			} else if (typeof record.message === 'string' && record.message !== '') {
				detail = record.message
			}
		}
	} catch {
		// 保留原始文本
	}

	return `HTTP ${response.status}${detail === '' ? '' : `：${detail}`}`
}

/**
 * 用 /models 端点测试 API Key 与网络连通性。
 * 只验证列举模型，不发送对话请求——智谱的对话端点不允许浏览器跨域。
 */
export async function testConnection(
	config: AIConfig,
): Promise<ConnectionTestResult> {
	const baseUrl = resolveBaseUrl(config)
	const startedAt = Date.now()

	try {
		const response = await fetch(`${baseUrl}/models`, {
			headers: authHeaders(config.apiKey),
		})
		const latencyMs = Date.now() - startedAt

		if (!response.ok) {
			return { ok: false, latencyMs, message: await readErrorMessage(response) }
		}

		const body = (await response.json()) as unknown
		const models = typeof body === 'object' && body !== null && Array.isArray(
			(body as Record<string, unknown>).data,
		)
			? (body as { data: unknown[] }).data.length
			: 0

		return {
			ok: true,
			latencyMs,
			message: models > 0 ? `连接成功，可用模型 ${models} 个` : '连接成功',
		}
	} catch (error) {
		const latencyMs = Date.now() - startedAt

		if (error instanceof TypeError) {
			return {
				ok: false,
				latencyMs,
				message: `无法连接 ${baseUrl}：跨域被拦截或网络不可达。`,
			}
		}

		return {
			ok: false,
			latencyMs,
			message: error instanceof Error ? error.message : String(error),
		}
	}
}

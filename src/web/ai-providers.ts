import providerRegistry from './providers.json';
import { getCatalogModels, isBudgetTier, type BudgetTier } from './model-catalog';

/**
 * 服务商 id 来自注册表（`providers.json`），因此是开放字符串而不是字面量联合：
 * 新增服务商只改那一份 JSON，界面与目录同步脚本都从它读取。
 */
export type AIProviderId = string

export type AIProvider = {
	id: AIProviderId
	name: string
	baseUrl: string
	/**
	 * models.dev 上对应的服务商 id。模型列表不写在这里——
	 * 硬编码清单必然漂移，改由内置目录快照提供（见 `model-catalog.ts`）。
	 */
	catalogId: string
	/**
	 * 浏览器能否直连该服务商的**对话**接口。
	 * `false` 表示预检响应里没有 `Access-Control-Allow-Origin`（实测结论），
	 * 直连必然 `Failed to fetch`，只有把 Base URL 指向自建代理才能用。
	 * 缺省视为 `true`。
	 */
	browserDirect?: boolean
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
	/**
	 * 思考档位（`'off'` 或目录给出的 effort 值）。
	 * 未设置表示跟随厂商默认，请求体里不追加任何推理字段。
	 */
	reasoningEffort?: string
	/** 输出上限档位。未设置等同 `auto`，即不发 `max_tokens`，由厂商默认决定 */
	maxTokensTier?: BudgetTier
	/** 注入预算档位。未设置等同 `auto`，即按模型上下文窗口自动推导，仅用于本地组装 prompt */
	contextBudgetTier?: BudgetTier
}

export const AI_PROVIDERS: AIProvider[] = providerRegistry;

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

export function getCatalogId(providerId: string): string {
	return getProvider(providerId)?.catalogId ?? providerId
}

export function resolveBaseUrl(config: AIConfig): string {
	const custom = config.baseUrl?.trim()

	if (custom !== undefined && custom !== '') {
		return custom.replace(/\/$/, '')
	}

	return getProvider(config.providerId)?.baseUrl ?? ''
}

function sanitizeChoice(value: unknown): string | undefined {
	if (typeof value !== 'string') {
		return undefined
	}

	const trimmed = value.trim()

	return trimmed === '' ? undefined : trimmed
}

/**
 * 档位只接受目录定义的那几个值；`auto` 等同未设置，因此不写进配置。
 * 历史遗留的数值字段（旧版存过裸 token 数）在这里被自然丢弃，退回 `auto`。
 */
function sanitizeTier(value: unknown): BudgetTier | undefined {
	return isBudgetTier(value) && value !== 'auto' ? value : undefined
}

/**
 * 只做「形状」清洗，不按模型规格改写：
 * 档位是比例而非绝对值，合法区间取决于具体模型，而 `normalizeAIConfig` 也是
 * 解密旧配置的唯一入口——在这里悄悄改写用户存过的值会让排查更困难。
 * 收敛在真正使用的地方做（`contextBudgetForTier` / `maxTokensForTier`）。
 */
export function normalizeAIConfig(input: Partial<AIConfig>): AIConfig {
	const provider = getProvider(input.providerId ?? DEFAULT_PROVIDER_ID) ??
		getProvider(DEFAULT_PROVIDER_ID)!
	const requestedModel = input.model?.trim() ?? ''
	const model = requestedModel !== ''
		? requestedModel
		: getCatalogModels(provider.catalogId)[0]?.id ?? ''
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

	const reasoningEffort = sanitizeChoice(input.reasoningEffort)

	if (reasoningEffort !== undefined) {
		config.reasoningEffort = reasoningEffort
	}

	const maxTokensTier = sanitizeTier(input.maxTokensTier)

	if (maxTokensTier !== undefined) {
		config.maxTokensTier = maxTokensTier
	}

	const contextBudgetTier = sanitizeTier(input.contextBudgetTier)

	if (contextBudgetTier !== undefined) {
		config.contextBudgetTier = contextBudgetTier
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
 * 加密配置。
 *
 * 没有 `crypto.subtle`（非安全上下文，例如 http + 非 localhost）时**直接拒绝**：
 * 早期版本会退化成 base64 明文并带 `plain.` 前缀，那等于把 Key 明文留在存储里，
 * 而「看起来存成功了」比「存不进去」危险得多。
 */
export async function encryptConfig(config: AIConfig): Promise<string> {
	const json = JSON.stringify(normalizeAIConfig(config))
	const subtle = globalThis.crypto?.subtle

	if (subtle === undefined) {
		throw new Error(
			'当前环境不支持 Web Crypto，无法加密保存 API Key。请通过 https 或 localhost 访问本站。',
		)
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

/**
 * 解密配置。
 *
 * 历史遗留的 `plain.` 载荷一律当作无效：读不出来就会被 `loadAIConfig` 清掉，
 * 明文不会继续躺在 storage 里。
 */
export async function decryptConfig(payload: string): Promise<AIConfig | null> {
	try {
		if (payload.startsWith('plain.')) {
			return null
		}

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
		const json = new TextDecoder().decode(plain)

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
	/**
	 * 上游 `/models` 返回的模型 ID（去重并按字典序排序）；仅连接成功时有值。
	 * 这是「账号下实际可用哪些模型」的唯一权威来源，目录只补规格。
	 */
	models?: string[]
}

function authHeaders(apiKey: string): Record<string, string> {
	const headers: Record<string, string> = {}

	if (apiKey !== '') {
		headers.Authorization = `Bearer ${apiKey}`
	}

	return headers
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 兼容 `data: [{ id }]`（OpenAI 惯例）与 `data: ['id']` 两种形态 */
function readModelIds(body: unknown): string[] {
	if (!isObject(body) || !Array.isArray(body.data)) {
		return []
	}

	const ids = new Set<string>()

	for (const item of body.data) {
		if (typeof item === 'string' && item !== '') {
			ids.add(item)
		} else if (isObject(item) && typeof item.id === 'string' && item.id !== '') {
			ids.add(item.id)
		}
	}

	return [...ids].sort((left, right) => left.localeCompare(right))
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
 * 用 /models 端点测试 API Key 与网络连通性，并取回可用模型列表。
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
		const models = readModelIds(body)

		return {
			ok: true,
			latencyMs,
			models,
			message: models.length > 0 ? `连接成功，可用模型 ${models.length} 个` : '连接成功',
		}
	} catch (error) {
		const latencyMs = Date.now() - startedAt

		if (error instanceof TypeError) {
			return {
				ok: false,
				latencyMs,
				message: `无法连接 ${baseUrl}：跨域被拦截、网络不可达，或该域名不在页面的 CSP 白名单里（自定义代理需在构建时通过 CSP_EXTRA_CONNECT 加入）。`,
			}
		}

		return {
			ok: false,
			latencyMs,
			message: error instanceof Error ? error.message : String(error),
		}
	}
}

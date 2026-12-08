import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AI_PROVIDERS,
  DEFAULT_PROVIDER_ID,
  clearAIConfig,
  decryptConfig,
  encryptConfig,
  getCatalogId,
  getProvider,
  loadAIConfig,
  maskApiKey,
  normalizeAIConfig,
  resolveBaseUrl,
  saveAIConfig,
  testConnection,
} from './ai-providers'
import { getCatalogModels } from './model-catalog'

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

class MemoryStorage implements Storage {
  private readonly map = new Map<string, string>()

  get length(): number {
    return this.map.size
  }

  clear(): void {
    this.map.clear()
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null
  }

  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null
  }

  removeItem(key: string): void {
    this.map.delete(key)
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value)
  }

  entries(): IterableIterator<[string, string]> {
    return this.map.entries()
  }
}

let sessionStore: MemoryStorage
let localStore: MemoryStorage

beforeEach(() => {
  sessionStore = new MemoryStorage()
  localStore = new MemoryStorage()
  vi.stubGlobal('sessionStorage', sessionStore)
  vi.stubGlobal('localStorage', localStore)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('provider catalog', () => {
  it('注册表覆盖已接入的七家服务商', () => {
    expect(AI_PROVIDERS.map((provider) => provider.id)).toStrictEqual([
      'deepseek',
      'zhipu',
      'moonshot',
      'dashscope',
      'minimax',
      'siliconflow',
      'openrouter',
    ])
    expect(getProvider('deepseek')?.name).toBe('DeepSeek')
    expect(getProvider('zhipu')?.name).toBe('智谱 GLM')
    expect(getProvider('unknown')).toBeUndefined()
  })

  it('每个服务商都指向 models.dev 上真实存在的目录', () => {
    for (const provider of AI_PROVIDERS) {
      expect(getCatalogModels(provider.catalogId).length).toBeGreaterThan(0)
    }

    expect(getCatalogId('deepseek')).toBe('deepseek')
    expect(getCatalogId('zhipu')).toBe('zhipuai')
  })

  it('Base URL 不带末尾斜杠，否则拼出来的 /models 会变成双斜杠', () => {
    for (const provider of AI_PROVIDERS) {
      expect(provider.baseUrl.startsWith('https://')).toBe(true)
      expect(provider.baseUrl.endsWith('/')).toBe(false)
    }
  })

  it('模型列表来自内置目录，而不是硬编码清单', () => {
    const ids = getCatalogModels(getCatalogId('zhipu')).map((model) => model.id)

    // 硬编码清单只列到 GLM-4.7，目录里已有 GLM-5 一代
    expect(ids).toContain('glm-5.4')
    expect(ids).not.toContain('glm-4-flash')
  })

  it('DeepSeek 默认使用官方地址', () => {
		expect(resolveBaseUrl(normalizeAIConfig({}))).toBe('https://api.deepseek.com')
	})

	it('只有智谱被标为不可浏览器直连', () => {
		expect(getProvider('zhipu')?.browserDirect).toBe(false)

		for (const provider of AI_PROVIDERS) {
			if (provider.id !== 'zhipu') {
				expect(provider.browserDirect).toBeUndefined()
			}
		}
	})
})

describe('normalizeAIConfig', () => {
  it('补全默认服务商与模型，并默认开启匿名模式', () => {
    expect(normalizeAIConfig({ apiKey: '  sk-test ' })).toStrictEqual({
      providerId: DEFAULT_PROVIDER_ID,
      apiKey: 'sk-test',
      model: 'deepseek-flash',
      anonymous: true,
    })
  })

  it('未设置的新字段不写入配置对象', () => {
    const config = normalizeAIConfig({ apiKey: 'sk-test' })

    expect('reasoningEffort' in config).toBe(false)
    expect('maxTokensTier' in config).toBe(false)
    expect('contextBudgetTier' in config).toBe(false)
  })

  it('保留合法的思考档位与预算档位', () => {
    expect(normalizeAIConfig({
      apiKey: 'sk-test',
      reasoningEffort: '  high ',
      maxTokensTier: 'balanced',
      contextBudgetTier: 'full',
    })).toMatchObject({
      reasoningEffort: 'high',
      maxTokensTier: 'balanced',
      contextBudgetTier: 'full',
    })
  })

  it('auto 档位等同未设置，不写进配置', () => {
    const config = normalizeAIConfig({
      apiKey: 'sk-test',
      maxTokensTier: 'auto',
      contextBudgetTier: 'auto',
    })

    expect('maxTokensTier' in config).toBe(false)
    expect('contextBudgetTier' in config).toBe(false)
  })

  it('丢弃空白思考档位、非法档位与旧版遗留的数值字段', () => {
    const config = normalizeAIConfig({
      apiKey: 'sk-test',
      reasoningEffort: '   ',
      maxTokensTier: 'turbo' as never,
      contextBudgetTier: 200_000 as never,
    })

    expect('reasoningEffort' in config).toBe(false)
    expect('maxTokensTier' in config).toBe(false)
    expect('contextBudgetTier' in config).toBe(false)
  })

  it('未知服务商回退到默认值', () => {
    expect(normalizeAIConfig({ providerId: 'openai' }).providerId)
      .toBe(DEFAULT_PROVIDER_ID)
  })

  it('保留自定义 Base URL 并去掉末尾斜杠', () => {
    expect(resolveBaseUrl(normalizeAIConfig({
      providerId: 'zhipu',
      apiKey: 'sk-test',
      model: 'glm-4-flash',
      baseUrl: 'https://proxy.example.com/v4/',
    }))).toBe('https://proxy.example.com/v4')
  })

  it('空白 Base URL 视为未设置', () => {
    expect(normalizeAIConfig({ baseUrl: '   ' }).baseUrl).toBeUndefined()
  })
})

describe('maskApiKey', () => {
  it('脱敏展示', () => {
    expect(maskApiKey('')).toBe('未配置')
    expect(maskApiKey('short')).toBe('*****')
    expect(maskApiKey('sk-1234567890abcd')).toBe('sk-1…abcd')
  })
})

describe('加密存储', () => {
  const config = normalizeAIConfig({
    apiKey: 'sk-secret-value',
    anonymous: false,
  })

  it('加密结果不含明文 Key 且可以解回', async () => {
    const payload = await encryptConfig(config)

    expect(payload.startsWith('v1.')).toBe(true)
    expect(payload).not.toContain('sk-secret-value')
    await expect(decryptConfig(payload)).resolves.toStrictEqual(config)
  })

  it('密文被篡改时解密返回 null', async () => {
    const payload = await encryptConfig(config)
    const tampered = `${payload.slice(0, -4)}AAAA`

    await expect(decryptConfig(tampered)).resolves.toBeNull()
  })

  it('无法识别的载荷返回 null', async () => {
		await expect(decryptConfig('not-a-valid-payload')).resolves.toBeNull()
	})

	it('历史遗留的 plain. 明文载荷一律视为无效', async () => {
		const plain = `plain.${btoa(JSON.stringify(config))}`

		await expect(decryptConfig(plain)).resolves.toBeNull()
	})

	it('没有 crypto.subtle 时拒绝保存，而不是退化成明文', async () => {
		vi.stubGlobal('crypto', {})

		await expect(encryptConfig(config)).rejects.toThrow(/Web Crypto/)
		// 拒绝发生在写存储之前：两个 storage 都不该出现任何痕迹
		expect(sessionStore.getItem('ai-coach:ai-config')).toBeNull()
		expect(localStore.getItem('ai-coach:ai-config')).toBeNull()
	})
})

describe('配置读写', () => {
  it('匿名模式写入 sessionStorage，关闭会话即消失', async () => {
    await saveAIConfig(normalizeAIConfig({ apiKey: 'sk-session', anonymous: true }))

    expect(sessionStore.getItem('ai-coach:ai-config')).not.toBeNull()
    expect(localStore.getItem('ai-coach:ai-config')).toBeNull()

    const loaded = await loadAIConfig()
    expect(loaded).toMatchObject({ apiKey: 'sk-session', anonymous: true })
  })

  it('关闭匿名模式写入 localStorage，并清理会话副本', async () => {
    await saveAIConfig(normalizeAIConfig({ apiKey: 'sk-persist', anonymous: true }))
    await saveAIConfig(normalizeAIConfig({ apiKey: 'sk-persist', anonymous: false }))

    expect(sessionStore.getItem('ai-coach:ai-config')).toBeNull()
    expect(localStore.getItem('ai-coach:ai-config')).not.toBeNull()

    const loaded = await loadAIConfig()
    expect(loaded).toMatchObject({ apiKey: 'sk-persist', anonymous: false })
  })

  it('存储内容不是明文 JSON', async () => {
    await saveAIConfig(normalizeAIConfig({ apiKey: 'sk-cipher-check', anonymous: false }))

    const raw = localStore.getItem('ai-coach:ai-config') ?? ''
    expect(raw).not.toContain('sk-cipher-check')
    expect(raw.startsWith('v1.')).toBe(true)
  })

  it('读取失败时清除残留并回退默认配置', async () => {
		localStore.setItem('ai-coach:ai-config', 'broken')

		const loaded = await loadAIConfig()

		expect(loaded).toStrictEqual(normalizeAIConfig({}))
		expect(localStore.getItem('ai-coach:ai-config')).toBeNull()
	})

	it('读到历史明文载荷时清掉它，不让明文继续留在存储里', async () => {
		const plain = `plain.${btoa(JSON.stringify(normalizeAIConfig({ apiKey: 'sk-plain' })))}`

		sessionStore.setItem('ai-coach:ai-config', plain)

		const loaded = await loadAIConfig()

		expect(loaded).toStrictEqual(normalizeAIConfig({}))
		expect(sessionStore.getItem('ai-coach:ai-config')).toBeNull()
		expect(localStore.getItem('ai-coach:ai-config')).toBeNull()
	})

  it('clearAIConfig 同时清理两种存储与历史明文键', async () => {
    localStore.setItem('apiKey', 'sk-legacy')
    localStore.setItem('model', 'gpt-3.5-turbo')
    await saveAIConfig(normalizeAIConfig({ apiKey: 'sk-a', anonymous: false }))
    await saveAIConfig(normalizeAIConfig({ apiKey: 'sk-b', anonymous: true }))

    clearAIConfig()

    expect(localStore.getItem('ai-coach:ai-config')).toBeNull()
    expect(sessionStore.getItem('ai-coach:ai-config')).toBeNull()
    expect(localStore.getItem('apiKey')).toBeNull()
    expect(localStore.getItem('model')).toBeNull()
    await expect(loadAIConfig()).resolves.toStrictEqual(normalizeAIConfig({}))
  })
})

describe('testConnection', () => {
  it('用 /models 校验 API Key 且只发送 Authorization', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] }),
    )

    const result = await testConnection(normalizeAIConfig({ apiKey: 'sk-test' }))

    expect(result).toMatchObject({
      ok: true,
      message: '连接成功，可用模型 2 个',
    })

    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('https://api.deepseek.com/models')
    expect(init?.headers).toStrictEqual({ Authorization: 'Bearer sk-test' })
  })

  it('返回去重并排序后的模型 ID 列表', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({
      data: [
        { id: 'deepseek-v4-pro' },
        { id: 'deepseek-flash' },
        { id: 'deepseek-v4-pro' },
        { id: '' },
        { name: '缺 id 的条目' },
      ],
    }))

    const result = await testConnection(normalizeAIConfig({ apiKey: 'sk-test' }))

    expect(result.ok).toBe(true)
    expect(result.models).toStrictEqual(['deepseek-flash', 'deepseek-v4-pro'])
  })

  it('兼容 data 为字符串数组的返回形态', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ data: ['glm-5.4', 'glm-5.3'] }),
    )

    const result = await testConnection(normalizeAIConfig({ apiKey: 'sk-test' }))

    expect(result.models).toStrictEqual(['glm-5.3', 'glm-5.4'])
  })

  it('失败时不返回模型列表', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ error: { message: 'Authentication Fails' } }, 401),
    )

    const result = await testConnection(normalizeAIConfig({ apiKey: 'sk-bad' }))

    expect(result.ok).toBe(false)
    expect(result.models).toBeUndefined()
  })

  it('区分 401 错误信息', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ error: { message: 'Authentication Fails' } }, 401),
    )

    await expect(testConnection(normalizeAIConfig({ apiKey: 'sk-bad' })))
      .resolves.toMatchObject({
        ok: false,
        message: 'HTTP 401：Authentication Fails',
      })
  })

  it('网络/CORS 失败给出提示', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))

    await expect(testConnection(normalizeAIConfig({ apiKey: 'sk-test' })))
      .resolves.toMatchObject({
        ok: false,
        message: expect.stringContaining('无法连接'),
      })
  })

  it('智谱使用默认地址', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ data: [] }),
    )

    await testConnection(normalizeAIConfig({
      providerId: 'zhipu',
      apiKey: 'sk-test',
      model: 'glm-4-flash',
    }))

    expect(String(fetchMock.mock.calls[0][0]))
      .toBe('https://open.bigmodel.cn/api/paas/v4/models')
  })
})

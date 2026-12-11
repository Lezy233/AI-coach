import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	DEFAULT_DEEPSEEK_BASE_URL,
	readUsage,
	requestChatCompletion,
	requestChatCompletionResult,
	type ChatMessage,
} from './client';

const messages: ChatMessage[] = [
	{ role: 'system', content: 'system prompt' },
	{ role: 'user', content: 'user prompt' },
];

function mockJsonResponse(body: unknown, status = 200): Response {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: async () => body,
	} as unknown as Response;
}

function mockInvalidJsonResponse(status = 200): Response {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: async () => {
			throw new SyntaxError('invalid json');
		},
	} as unknown as Response;
}

function mockChatResponse(content: string, finishReason = 'stop'): Response {
	return mockJsonResponse({
		choices: [
			{
				message: { role: 'assistant', content },
				finish_reason: finishReason,
			},
		],
	});
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('requestChatCompletion', () => {
	it('发送 DeepSeek 兼容的 Chat Completions 请求并返回 content', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockChatResponse('{"summary":"ok"}'),
		);

		const content = await requestChatCompletion(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
			baseUrl: 'https://api.example.com/v1',
			temperature: 0.3,
			maxTokens: 512,
		});

		expect(content).toBe('{"summary":"ok"}');

		const [url, init] = fetchMock.mock.calls[0];
		expect(String(url)).toBe('https://api.example.com/v1/chat/completions');
		expect(init).toMatchObject({
			method: 'POST',
			headers: {
				Authorization: 'Bearer sk-test',
				'Content-Type': 'application/json',
			},
		});

		expect(JSON.parse(String(init?.body))).toStrictEqual({
			model: 'deepseek-chat',
			messages,
			stream: false,
			response_format: { type: 'json_object' },
			temperature: 0.3,
			max_tokens: 512,
		});
	});

	it('使用默认 DeepSeek 地址', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockChatResponse('{"summary":"ok"}'),
		);

		await requestChatCompletion(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
		});

		expect(String(fetchMock.mock.calls[0][0]))
			.toBe(`${DEFAULT_DEEPSEEK_BASE_URL}/chat/completions`);
	});

	it('优先抛出 DeepSeek 错误信封中的 message', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockJsonResponse({ error: { message: 'Invalid API key' } }, 401),
		);

		await expect(requestChatCompletion(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
		})).rejects.toThrow('Invalid API key');
	});

	it('非 2xx 且响应不是 JSON 时报告 HTTP 状态', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockInvalidJsonResponse(500),
		);

		await expect(requestChatCompletion(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
		})).rejects.toThrow('模型接口 HTTP 请求失败：500');
	});

	it('2xx 但响应不是 JSON 时报告格式错误', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockInvalidJsonResponse(200),
		);

		await expect(requestChatCompletion(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
		})).rejects.toThrow('模型接口返回的不是 JSON');
	});

	it('拒绝缺少 choices 的响应', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockJsonResponse({ choices: [] }),
		);

		await expect(requestChatCompletion(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
		})).rejects.toThrow('模型响应缺少 choices');
	});

	it('拒绝空 content', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockChatResponse('   '),
		);

		await expect(requestChatCompletion(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
		})).rejects.toThrow('模型响应内容为空');
	});

	it('拒绝被截断的输出', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockChatResponse('{"summary":"ok"}', 'length'),
		);

		await expect(requestChatCompletion(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
		})).rejects.toThrow('模型输出被截断');
	});

	it('请求前已取消时抛出 AbortError 且不发起 fetch', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch');
		const controller = new AbortController();
		controller.abort();

		await expect(requestChatCompletion(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
			signal: controller.signal,
		})).rejects.toMatchObject({ name: 'AbortError' });

		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('拒绝空消息和空 API Key', async () => {
		await expect(requestChatCompletion([], {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
		})).rejects.toThrow('分析消息不能为空');

		await expect(requestChatCompletion(messages, {
			apiKey: '   ',
			model: 'deepseek-chat',
		})).rejects.toThrow('API Key 不能为空');
	});
});

describe('readUsage', () => {
	it('读出三项用量', () => {
		expect(readUsage({
			usage: { prompt_tokens: 2_431, completion_tokens: 780, total_tokens: 3_211 },
		})).toStrictEqual({
			promptTokens: 2_431,
			completionTokens: 780,
			totalTokens: 3_211,
		});
	});

	it('没有 usage 时返回 undefined 而不是抛错', () => {
		// 不是所有 OpenAI 兼容服务商都会返回 usage
		expect(readUsage({ choices: [] })).toBeUndefined();
		expect(readUsage({ usage: null })).toBeUndefined();
		expect(readUsage({ usage: [] })).toBeUndefined();
		expect(readUsage(null)).toBeUndefined();
		expect(readUsage('usage')).toBeUndefined();
	});

	it('字段类型不对或为负时当缺失，不影响其余字段', () => {
		expect(readUsage({
			usage: { prompt_tokens: '2431', completion_tokens: 780, total_tokens: -1 },
		})).toStrictEqual({ completionTokens: 780 });
	});

	it('三项全不可用时返回 undefined', () => {
		expect(readUsage({ usage: { prompt_tokens: null, completion_tokens: {}, total_tokens: 'x' } }))
			.toBeUndefined();
	});
});

describe('requestChatCompletionResult', () => {
	it('正文与用量一起返回', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockJsonResponse({
				choices: [
					{
						message: { role: 'assistant', content: '{"summary":"ok"}' },
						finish_reason: 'stop',
					},
				],
				usage: { prompt_tokens: 1_200, completion_tokens: 300, total_tokens: 1_500 },
			}),
		);

		await expect(requestChatCompletionResult(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
		})).resolves.toStrictEqual({
			content: '{"summary":"ok"}',
			usage: { promptTokens: 1_200, completionTokens: 300, totalTokens: 1_500 },
		});
	});

	it('服务商不返回 usage 时结果里没有这个键', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockChatResponse('{"summary":"ok"}'),
		);

		const result = await requestChatCompletionResult(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
		});

		expect(result).toStrictEqual({ content: '{"summary":"ok"}' });
	});

	it('只取正文的旧入口行为不变', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockJsonResponse({
				choices: [
					{
						message: { role: 'assistant', content: '{"summary":"ok"}' },
						finish_reason: 'stop',
					},
				],
				usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
			}),
		);

		await expect(requestChatCompletion(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
		})).resolves.toBe('{"summary":"ok"}');
	});
});

describe('requestChatCompletion 的扩展字段', () => {
	it('未传 extraBody 时请求体不含任何推理字段', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockChatResponse('{"summary":"ok"}'),
		);

		await requestChatCompletion(messages, { apiKey: 'sk-test', model: 'deepseek-chat' });

		const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as Record<string, unknown>;

		expect(body).toStrictEqual({
			model: 'deepseek-chat',
			messages,
			stream: false,
			response_format: { type: 'json_object' },
		});
	});

	it('extraBody 合并进请求体且排在通用字段之后', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockChatResponse('{"summary":"ok"}'),
		);

		await requestChatCompletion(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
			maxTokens: 512,
			extraBody: { reasoning_effort: 'high' },
		});

		const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as Record<string, unknown>;

		expect(body).toStrictEqual({
			model: 'deepseek-chat',
			messages,
			stream: false,
			response_format: { type: 'json_object' },
			max_tokens: 512,
			reasoning_effort: 'high',
		});
	});

	it('jsonMode 为 false 时不发 response_format', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			mockChatResponse('{"summary":"ok"}'),
		);

		await requestChatCompletion(messages, {
			apiKey: 'sk-test',
			model: 'deepseek-chat',
			jsonMode: false,
		});

		const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as Record<string, unknown>;

		expect(body).not.toHaveProperty('response_format');
	});
});

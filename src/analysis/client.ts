export type ChatRole = 'system' | 'user' | 'assistant';

export type ChatMessage = {
	role: ChatRole;
	content: string;
};

export type AnalysisClientOptions = {
	apiKey: string;
	model: string;
	baseUrl?: string;
	signal?: AbortSignal;
	temperature?: number;
	maxTokens?: number;
	/**
	 * 追加到请求体的厂商特定字段（思考档位等），在其它字段之后合并。
	 * 未设置时不追加任何内容，请求体与改动前完全一致。
	 */
	extraBody?: Record<string, unknown>;
	/**
	 * 是否要求 JSON 输出。目录标注该模型不支持结构化输出时应传 `false`，
	 * 否则厂商会直接 400。默认 `true`。
	 */
	jsonMode?: boolean;
};

export const DEFAULT_DEEPSEEK_BASE_URL = 'https://api.deepseek.com';

const CHAT_COMPLETIONS_PATH = 'chat/completions';

type UnknownRecord = Record<string, unknown>;

function isObject(value: unknown): value is UnknownRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function buildChatCompletionsUrl(baseUrl: string): URL {
	const normalized = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
	return new URL(CHAT_COMPLETIONS_PATH, normalized);
}

function readApiError(body: unknown): string | undefined {
	if (!isObject(body) || !isObject(body.error)) {
		return undefined;
	}

	const message = body.error.message;

	if (typeof message === 'string' && message.length > 0) {
		return message;
	}

	return '模型接口返回错误';
}

function readAssistantContent(body: unknown): string {
	if (!isObject(body)) {
		throw new Error('模型响应不是 JSON 对象');
	}

	const choices = body.choices;

	if (!Array.isArray(choices) || choices.length === 0) {
		throw new Error('模型响应缺少 choices');
	}

	const choice = choices[0];

	if (!isObject(choice) || !isObject(choice.message)) {
		throw new Error('模型响应缺少 message');
	}

	if (choice.finish_reason === 'length') {
		throw new Error('模型输出被截断，请减少输入或重试');
	}

	if (choice.finish_reason === 'content_filter') {
		throw new Error('模型输出被内容过滤，请调整输入或重试');
	}

	const content = choice.message.content;

	if (typeof content !== 'string' || content.trim().length === 0) {
		throw new Error('模型响应内容为空');
	}

	return content;
}

/**
 * 调用 OpenAI 兼容的 Chat Completions 接口，返回 assistant 的原始文本。
 *
 * 体检与咨询两种模式共用这一条通道，区别只在传入的 messages 与结果解析
 * （`parse.ts` / `consult-parse.ts`）。
 */
export async function requestChatCompletion(
	messages: ChatMessage[],
	options: AnalysisClientOptions,
): Promise<string> {
	if (messages.length === 0) {
		throw new Error('分析消息不能为空');
	}

	if (options.apiKey.trim().length === 0) {
		throw new Error('API Key 不能为空');
	}

	if (options.model.trim().length === 0) {
		throw new Error('模型不能为空');
	}

	if (options.signal?.aborted === true) {
		throw new DOMException('请求已取消', 'AbortError');
	}

	const requestBody: Record<string, unknown> = {
		model: options.model,
		messages,
		stream: false,
	};

	if (options.jsonMode !== false) {
		requestBody.response_format = { type: 'json_object' };
	}

	if (options.temperature !== undefined) {
		requestBody.temperature = options.temperature;
	}

	if (options.maxTokens !== undefined) {
		requestBody.max_tokens = options.maxTokens;
	}

	// 放最后：厂商特定字段应当能覆盖上面的通用字段
	if (options.extraBody !== undefined) {
		Object.assign(requestBody, options.extraBody);
	}

	const endpoint = buildChatCompletionsUrl(
		options.baseUrl ?? DEFAULT_DEEPSEEK_BASE_URL,
	);

	let response: Response;

	try {
		response = await fetch(endpoint, {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${options.apiKey}`,
				'Content-Type': 'application/json',
			},
			body: JSON.stringify(requestBody),
			signal: options.signal,
		});
	} catch (error) {
		if (error instanceof TypeError) {
			throw new Error(
				`无法直连 ${endpoint.origin}：浏览器跨域（CORS）被拦截、网络不可达，或该域名不在页面的 CSP 白名单里（自定义代理需在构建时通过 CSP_EXTRA_CONNECT 加入）。`,
				{ cause: error },
			);
		}

		throw error;
	}

	let body: unknown;
	let isJson = true;

	try {
		body = await response.json();
	} catch {
		isJson = false;
	}

	const apiError = readApiError(body);

	if (apiError !== undefined) {
		throw new Error(apiError);
	}

	if (!response.ok) {
		throw new Error(`模型接口 HTTP 请求失败：${response.status}`);
	}

	if (!isJson) {
		throw new Error('模型接口返回的不是 JSON');
	}

	return readAssistantContent(body);
}

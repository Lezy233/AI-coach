import type { AccountVerifyFailure } from "../domain/account";

export type JsonHttpResult =
	| { kind: "response"; status: number; payload: unknown }
	| { kind: "failure"; failure: AccountVerifyFailure };

export type JsonHttpOptions = {
	/** 平台展示名，用于错误文案 */
	label: string;
	fetchImpl?: typeof fetch;
	signal?: AbortSignal;
};

function isAbortError(error: unknown): boolean {
	return error instanceof Error && error.name === "AbortError";
}

/**
 * 把"发请求 + 解析 JSON"收敛成三种结局：
 * 拿到响应（含非 2xx 与不可解析的 body）、网络层失败、被取消。
 *
 * 不在这里判断状态码：不同平台的"查不到"落在不同状态码上
 * （Codeforces 用 200 + `status: FAILED`，kenkoooo 用 404），
 * 由各平台的 verify 决定语义。
 */
export async function requestJson(
	url: string,
	options: JsonHttpOptions,
): Promise<JsonHttpResult> {
	const doFetch = options.fetchImpl ?? fetch;

	let response: Response;

	try {
		response = await doFetch(url, { signal: options.signal });
	} catch (error) {
		if (isAbortError(error)) {
			return {
				kind: "failure",
				failure: { reason: "aborted", message: "校验已取消。" },
			};
		}

		return {
			kind: "failure",
			failure: {
				reason: "network",
				message: `无法访问 ${options.label}，请检查网络或稍后重试。`,
			},
		};
	}

	// body 不是合法 JSON 时归为 payload: null，交给调用方按"结构异常"处理
	const payload: unknown = await response.json().catch(() => null);

	return { kind: "response", status: response.status, payload };
}

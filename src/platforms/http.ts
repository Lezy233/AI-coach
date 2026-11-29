/**
 * 平台适配层共用的 HTTP 原语。
 *
 * 只有"发请求 + 解析 JSON + 可取消的延时"三件事，不含任何平台语义：
 * 状态码如何解读、body 结构是否合法，都由各平台的 verify / fetch 决定。
 */

export type HttpFailureReason = "network" | "aborted";

export type JsonHttpResult =
	| { kind: "response"; status: number; payload: unknown }
	| { kind: "failure"; reason: HttpFailureReason; message: string };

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
 * 把"发请求 + 解析 JSON"收敛成两类结局：
 * 拿到响应（含非 2xx 与不可解析的 body）、请求失败（网络 / 被取消）。
 *
 * 不在这里判断状态码：不同平台的"查不到"落在不同状态码上
 * （Codeforces 用 HTTP 400 + `status: FAILED`，kenkoooo 用 404），
 * 由调用方按平台语义分派。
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
			return { kind: "failure", reason: "aborted", message: "请求已取消。" };
		}

		return {
			kind: "failure",
			reason: "network",
			message: `无法访问 ${options.label}，请检查网络或稍后重试。`,
		};
	}

	// body 不是合法 JSON 时归为 payload: null，交给调用方按"结构异常"处理
	const payload: unknown = await response.json().catch(() => null);

	return { kind: "response", status: response.status, payload };
}

/**
 * 可取消的延时，用于遵守各平台的请求节奏要求。
 *
 * 平台层面的节流（如 Codeforces 1 次 / 2 秒）是硬性契约，
 * 因此延时必须可被 AbortSignal 打断，否则用户取消后仍会空等。
 */
export function sleep(
	milliseconds: number,
	signal?: AbortSignal,
): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted === true) {
			reject(new DOMException("请求已取消", "AbortError"));
			return;
		}

		const timer = globalThis.setTimeout(resolve, milliseconds);

		signal?.addEventListener(
			"abort",
			() => {
				clearTimeout(timer);
				reject(new DOMException("请求已取消", "AbortError"));
			},
			{ once: true },
		);
	});
}

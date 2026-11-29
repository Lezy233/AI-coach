import {
	accountFailure,
	parseAccountInput,
	type AccountVerifyResult,
	type CodeforcesProfile,
} from "../account";
import { requestJson } from "../http";
import {
	CODEFORCES_API_BASE,
	CODEFORCES_PLATFORM,
	CODEFORCES_USER_INFO_PATH,
} from "./contract";
import { parseUserInfoResponse, type CodeforcesUser } from "./guards";

export type VerifyAccountOptions = {
	/** 便于测试注入；默认用全局 fetch */
	fetchImpl?: typeof fetch;
	signal?: AbortSignal;
};

export function toCodeforcesProfile(user: CodeforcesUser): CodeforcesProfile {
	return {
		platform: "Codeforces",
		handle: user.handle,
		rating: user.rating,
		maxRating: user.maxRating,
		rank: user.rank,
		organization: user.organization,
		avatarUrl: user.avatarUrl,
	};
}

/**
 * 校验 Codeforces handle 并返回规范化后的账号。
 *
 * 只发一个请求（`user.info`），既确认存在性又取回规范写法，
 * 因此这里不可能拿到 `submissionCount` 之类的统计——那是抓取层的事。
 */
export async function verifyCodeforcesAccount(
	rawInput: string,
	options: VerifyAccountOptions = {},
): Promise<AccountVerifyResult> {
	const handle = parseAccountInput("Codeforces", rawInput);

	if (handle === null) {
		return accountFailure(
			"invalid-input",
			"Codeforces 用户名只允许字母、数字与 . _ -，也可以直接粘贴个人主页链接。",
		);
	}

	const url = `${CODEFORCES_API_BASE}${CODEFORCES_USER_INFO_PATH}?handles=${encodeURIComponent(handle)}`;
	const response = await requestJson(url, {
		label: "Codeforces",
		fetchImpl: options.fetchImpl,
		signal: options.signal,
	});

	if (response.kind === "failure") {
		return {
		ok: false,
		failure: { reason: response.reason, message: response.message },
	};
	}

	// 注意顺序：Codeforces 对"查不到用户"返回的是 HTTP 400 + `status: FAILED` 的 JSON，
	// 因此必须先解析 body 再判断状态码，否则会把它误报成网络错误。
	const parsed = parseUserInfoResponse(response.payload);

	if (parsed.kind === "failed") {
		const reason = /not found/i.test(parsed.comment) ? "not-found" : "invalid-input";

		return accountFailure(
			reason,
			reason === "not-found"
				? `Codeforces 查不到该用户（${parsed.comment}）。`
				: `Codeforces 拒绝了该用户名：${parsed.comment}`,
		);
	}

	if (parsed.kind === "malformed") {
		if (response.status !== 200) {
			return accountFailure(
				"network",
				`Codeforces 返回 HTTP ${String(response.status)}，请稍后重试。`,
			);
		}

		return accountFailure(
			"bad-response",
			`Codeforces 响应结构异常：${parsed.detail}`,
		);
	}

	if (response.status !== 200) {
		return accountFailure(
			"network",
			`Codeforces 返回 HTTP ${String(response.status)}，请稍后重试。`,
		);
	}

	if (parsed.user === null) {
		return accountFailure("not-found", "Codeforces 查不到该用户，请确认用户名。");
	}

	return {
		ok: true,
		account: {
			platform: CODEFORCES_PLATFORM,
			input: rawInput.trim(),
			handle: parsed.user.handle,
			verifiedAt: new Date(),
			profile: toCodeforcesProfile(parsed.user),
		},
	};
}

import {
	accountFailure,
	parseAccountInput,
	type AccountVerifyFailure,
	type AccountVerifyResult,
	type AtCoderProfile,
} from "../account";
import { requestJson } from "../http";
import {
	ATCODER_AC_RANK_PATH,
	ATCODER_API_BASE,
	ATCODER_PLATFORM,
	ATCODER_SUBMISSIONS_PAGE_LIMIT,
	ATCODER_SUBMISSIONS_PATH,
} from "./contract";
import {
	parseAcRankResponse,
	parseSubmissionsResponse,
	type AtCoderSubmissionSample,
} from "./guards";

export type VerifyAccountOptions = {
	/** 便于测试注入；默认用全局 fetch */
	fetchImpl?: typeof fetch;
	signal?: AbortSignal;
};

type AcRankLookup =
	| { kind: "ok"; acCount: number; acRank: number | null }
	| { kind: "not-found" }
	| { kind: "failure"; failure: AccountVerifyFailure };

async function lookupAcRank(
	userId: string,
	options: VerifyAccountOptions,
): Promise<AcRankLookup> {
	const url = `${ATCODER_API_BASE}${ATCODER_AC_RANK_PATH}?user=${encodeURIComponent(userId)}`;
	const response = await requestJson(url, {
		label: "AtCoder 数据服务",
		fetchImpl: options.fetchImpl,
		signal: options.signal,
	});

	if (response.kind === "failure") {
		return {
			kind: "failure",
			failure: { reason: response.reason, message: response.message },
		};
	}

	// 【实测 2026-11-30】不存在的用户返回 404 {"error":"not found"}
	if (response.status === 404) {
		return { kind: "not-found" };
	}

	if (response.status !== 200) {
		return {
			kind: "failure",
			failure: {
				reason: "network",
				message: `AtCoder 数据服务返回 HTTP ${String(response.status)}，请稍后重试。`,
			},
		};
	}

	const parsed = parseAcRankResponse(response.payload);

	if (parsed.kind === "malformed") {
		return {
			kind: "failure",
			failure: {
				reason: "bad-response",
				message: `AtCoder 数据服务响应结构异常：${parsed.detail}`,
			},
		};
	}

	return { kind: "ok", acCount: parsed.acCount, acRank: parsed.acRank };
}

function toAtCoderProfile(
	userId: string,
	items: AtCoderSubmissionSample[],
	acRank: AcRankLookup,
): AtCoderProfile {
	const earliest = items.reduce(
		(min, item) => (item.epochSecond < min ? item.epochSecond : min),
		items[0].epochSecond,
	);

	return {
		platform: "AtCoder",
		userId,
		acCount: acRank.kind === "ok" ? acRank.acCount : null,
		acRank: acRank.kind === "ok" ? acRank.acRank : null,
		sampledSubmissions: items.length,
		sampledTruncated: items.length >= ATCODER_SUBMISSIONS_PAGE_LIMIT,
		firstSubmitAt: new Date(earliest * 1000),
	};
}

/**
 * 校验 AtCoder 用户名并返回规范化后的账号。
 *
 * 为什么不直接问"这个用户存在吗"：kenkoooo 没有用户资料接口。
 * 因此先用 `user/submissions?from_second=0` 取最早一页——
 * 非空即证明存在，且首条的 `user_id` 就是**接口回显的规范写法**
 * （实测用 `Tourist` 查询，返回记录的 `user_id` 是 `tourist`）。
 */
export async function verifyAtCoderAccount(
	rawInput: string,
	options: VerifyAccountOptions = {},
): Promise<AccountVerifyResult> {
	const userId = parseAccountInput("AtCoder", rawInput);

	if (userId === null) {
		return accountFailure(
			"invalid-input",
			"AtCoder 用户名只允许字母、数字与 . _ -，也可以直接粘贴个人主页链接。",
		);
	}

	const url = `${ATCODER_API_BASE}${ATCODER_SUBMISSIONS_PATH}?user=${encodeURIComponent(userId)}&from_second=0`;
	const response = await requestJson(url, {
		label: "AtCoder 数据服务",
		fetchImpl: options.fetchImpl,
		signal: options.signal,
	});

	if (response.kind === "failure") {
		return {
			ok: false,
			failure: { reason: response.reason, message: response.message },
		};
	}

	if (response.status !== 200) {
		return accountFailure(
			"network",
			`AtCoder 数据服务返回 HTTP ${String(response.status)}，请稍后重试。`,
		);
	}

	const parsed = parseSubmissionsResponse(response.payload);

	if (parsed.kind === "malformed") {
		return accountFailure(
			"bad-response",
			`AtCoder 数据服务响应结构异常：${parsed.detail}`,
		);
	}

	if (parsed.items.length > 0) {
		const canonical = parsed.items[0].userId;
		const acRank = await lookupAcRank(canonical, options);

		// 提交已经证明用户存在，AC 统计拿不到就降级为"未知"，不阻断绑定；
		// 但取消信号要如实上报。
		if (acRank.kind === "failure" && acRank.failure.reason === "aborted") {
			return { ok: false, failure: acRank.failure };
		}

		return {
			ok: true,
			account: {
				platform: ATCODER_PLATFORM,
				input: rawInput.trim(),
				handle: canonical,
				verifiedAt: new Date(),
				profile: toAtCoderProfile(canonical, parsed.items, acRank),
			},
		};
	}

	// 首页为空：可能是用户不存在，也可能是新账号尚无提交。
	// kenkoooo 对这两种情况的 `user/submissions` 都返回 []，所以用 ac_rank 兜底，
	// 并让文案保留这个歧义，不谎称"不存在"。
	const acRank = await lookupAcRank(userId, options);

	if (acRank.kind === "failure") {
		return { ok: false, failure: acRank.failure };
	}

	if (acRank.kind === "not-found") {
		return accountFailure(
			"not-found",
			"未找到该用户名的提交记录。若这是刚注册、尚未提交的账号，请先在 AtCoder 提交一题再绑定。",
		);
	}

	return {
		ok: true,
		account: {
			platform: ATCODER_PLATFORM,
			// 没有提交记录就无法拿到回显的规范写法，只能沿用输入
			handle: userId,
			input: rawInput.trim(),
			verifiedAt: new Date(),
			profile: {
				platform: "AtCoder",
				userId,
				acCount: acRank.acCount,
				acRank: acRank.acRank,
				sampledSubmissions: 0,
				sampledTruncated: false,
				firstSubmitAt: null,
			},
		},
	};
}

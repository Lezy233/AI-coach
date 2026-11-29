/**
 * 平台账号绑定。
 *
 * 账号在本项目里不是"身份证明"，只是"要抓谁的数据"：
 * Codeforces 与 AtCoder 的提交接口都是匿名公开的，因此这里不保存密码、
 * Cookie 或 API Key，只保存平台可回显的规范标识。
 */

/** 有明确个人提交记录通道、需要绑定账号的平台 */
export const ACCOUNT_PLATFORMS = ["Luogu", "Codeforces", "AtCoder"] as const;

export type AccountPlatform = (typeof ACCOUNT_PLATFORMS)[number];

export type CodeforcesProfile = {
	platform: "Codeforces";
	/** 接口回显的规范写法；大小写可能与用户输入不同 */
	handle: string;
	rating: number | null;
	maxRating: number | null;
	rank: string | null;
	organization: string | null;
	avatarUrl: string | null;
};

export type AtCoderProfile = {
	platform: "AtCoder";
	/** 接口回显的规范写法 */
	userId: string;
	/** AC 题数；null 表示平台未提供（非零 AC 才可查） */
	acCount: number | null;
	acRank: number | null;
	/** from_second=0 首页返回的条数（单页上限 500） */
	sampledSubmissions: number;
	/** 首页达到单页上限，说明历史更长 */
	sampledTruncated: boolean;
	/** 首页最早一条的提交时间 */
	firstSubmitAt: Date | null;
};

export type LuoguProfile = {
	platform: "Luogu";
	uid: number;
};

export type AccountProfile =
	| CodeforcesProfile
	| AtCoderProfile
	| LuoguProfile;

export type PlatformAccount = {
	platform: AccountPlatform;
	/** 用户输入的原文，用于回显与纠错 */
	input: string;
	/** 规范标识：接口回显值；洛谷为手填 UID */
	handle: string;
	verifiedAt: Date;
	profile: AccountProfile;
};

export type AccountVerifyFailureReason =
	/** 本地就能判定格式不合法，未发起请求 */
	| "invalid-input"
	/** 平台明确查不到该用户 */
	| "not-found"
	/** 网络不可达、跨域被拦或非 2xx */
	| "network"
	/** 返回结构不符合契约（平台改版信号） */
	| "bad-response"
	| "aborted";

export type AccountVerifyFailure = {
	reason: AccountVerifyFailureReason;
	message: string;
};

export type AccountVerifyResult =
	| { ok: true; account: PlatformAccount }
	| { ok: false; failure: AccountVerifyFailure };

export function accountFailure(
	reason: AccountVerifyFailureReason,
	message: string,
): AccountVerifyResult {
	return { ok: false, failure: { reason, message } };
}

// ---------------------------------------------------------------------------
// 输入解析
// ---------------------------------------------------------------------------

/**
 * 平台允许的标识字符：字母、数字与 . _ -。
 * 上限 64 用于挡掉误粘贴的长文本；不追求精确复刻平台规则——
 * 真正的裁决者是后续接口校验。
 */
const HANDLE_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

const CODEFORCES_PROFILE_URL = /codeforces\.com\/profile\/([^/?#\s]+)/i;
const ATCODER_USER_URL = /atcoder\.jp\/users\/([^/?#\s]+)/i;
const LUOGU_USER_URL = /luogu\.com(?:\.cn)?\/user\/(\d+)/i;

/**
 * 把"用户可能粘贴的任何写法"收敛成平台标识：
 * 主页链接、`@handle`、纯 ID 三种都接受；无法收敛时返回 null。
 */
export function parseAccountInput(
	platform: AccountPlatform,
	raw: string,
): string | null {
	const trimmed = raw.trim().replace(/^@+/, "");

	if (trimmed === "") {
		return null;
	}

	if (platform === "Luogu") {
		const matched = trimmed.match(LUOGU_USER_URL);
		const digits = matched?.[1] ?? trimmed;

		if (!/^\d{1,10}$/.test(digits)) {
			return null;
		}

		const uid = Number(digits);

		return uid > 0 ? String(uid) : null;
	}

	const fromUrl = platform === "Codeforces"
		? trimmed.match(CODEFORCES_PROFILE_URL)
		: trimmed.match(ATCODER_USER_URL);
	const handle = fromUrl?.[1] ?? trimmed;

	return HANDLE_PATTERN.test(handle) ? handle : null;
}

/**
 * 洛谷没有可跨域调用的用户接口，只能做格式校验。
 * 真实提交记录由浏览器扩展抓取后导出 JSON 导入。
 */
export function verifyLuoguAccountInput(raw: string): AccountVerifyResult {
	const uid = parseAccountInput("Luogu", raw);

	if (uid === null) {
		return {
			ok: false,
			failure: {
				reason: "invalid-input",
				message: "洛谷 UID 必须是正整数，例如 851600；也可以直接粘贴个人主页链接。",
			},
		};
	}

	return {
		ok: true,
		account: {
			platform: "Luogu",
			input: raw.trim(),
			handle: uid,
			verifiedAt: new Date(),
			profile: { platform: "Luogu", uid: Number(uid) },
		},
	};
}

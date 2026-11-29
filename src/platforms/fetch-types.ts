import type { Submission } from "../domain/submission";

/**
 * 抓取层的失败分类。
 *
 * 与账号校验的 `AccountVerifyFailureReason` 刻意分开：校验只有一次请求、
 * 失败即终止；抓取是分页循环，需要区分"被限流（可退避重试）"这种中间态。
 */
export type FetchFailureReason =
	/** 网络不可达、跨域被拦或非 2xx */
	| "network"
	/** 用户取消 */
	| "aborted"
	/** 平台明确表示调用过快；稍后重试可能成功，重试前必须退避 */
	| "rate-limited"
	/** 平台明确查不到该用户 */
	| "not-found"
	/** 响应结构不符合契约（平台改版信号）或分页未收敛 */
	| "bad-response";

export class PlatformFetchError extends Error {
	readonly reason: FetchFailureReason;

	constructor(reason: FetchFailureReason, message: string) {
		super(message);
		this.name = "PlatformFetchError";
		this.reason = reason;
	}
}

export function isPlatformFetchError(
	error: unknown,
): error is PlatformFetchError {
	return error instanceof PlatformFetchError;
}

export type FetchProgress = {
	/** 本次累计收集到的新记录数（不含被跳过的非终态记录） */
	fetched: number;
	/** 已完成的请求页数（1-based） */
	page: number;
	/** 因平台仍在判题而跳过、留待下次同步重取的条数 */
	pendingSkipped: number;
};

export type PlatformFetchResult = {
	/** 本次新拉到的记录；**不含**本地已有记录与非终态记录 */
	submissions: Submission[];
	/** 因仍非终态（判题中 / 待重判）而跳过的条数 */
	pendingSkipped: number;
	/**
	 * 是否已覆盖到本地已有记录。
	 *
	 * `true` 表示增量正常收敛；`false` 表示一直翻到了数据尽头，
	 * 即首次全量抓取或本地数据被清空过。
	 */
	reachedKnown: boolean;
	/** 实际发出的请求数，便于观察配额消耗 */
	pages: number;
};

export type PlatformFetchOptions = {
	/**
	 * 本地已有的同平台提交记录，仅用于推导增量游标。
	 * 调用方负责先按平台族过滤（Codeforces 需同时包含 CFGym）。
	 */
	known?: readonly Submission[];
	signal?: AbortSignal;
	onProgress?: (progress: FetchProgress) => void;
	/** 便于测试注入；默认用全局 fetch */
	fetchImpl?: typeof fetch;
	/** 覆盖平台最小请求间隔（毫秒）。默认取契约常量，测试传 0 */
	minIntervalMs?: number;
	/**
	 * 是否补全题名与难度。**仅 AtCoder 生效**（默认 true）。
	 *
	 * 关闭后 `problem.name` 会退化为题目 id，仅供测试或离线场景使用。
	 */
	withProblemMetadata?: boolean;
};

/**
 * 单次同步的页数上限，纯粹是防死循环的安全阀。
 *
 * Codeforces 按 1000 条/页、AtCoder 按 500 条/页计，200 页已远超任何
 * 真实用户的提交量；触顶说明分页契约被违反，应当报错而不是静默截断。
 */
export const MAX_PAGES_PER_SYNC = 200;

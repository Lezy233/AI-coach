import type { Verdict } from "../../domain/submission";
import type { AccountPlatform } from "../account";

/** 账号绑定维度用窄类型；Submission.platform 是更宽的 Platform 枚举，赋值时自动兼容 */
export const ATCODER_PLATFORM: AccountPlatform = "AtCoder";

/** kenkoooo AtCoder Problems 的公开 API，响应带 `Access-Control-Allow-Origin: *` */
export const ATCODER_API_BASE = "https://kenkoooo.com/atcoder/atcoder-api/v3";

/** 【实测 2026-11-30】按 `from_second` 升序返回，单页上限 500 条 */
export const ATCODER_SUBMISSIONS_PATH = "/user/submissions";

/** 【实测 2026-11-30】存在返回 `{count, rank}`；不存在返回 404 `{"error":"not found"}` */
export const ATCODER_AC_RANK_PATH = "/user/ac_rank";

/** 【实测 2026-11-30】`from_second=0` 返回 500 条即封顶，说明更早之外仍有历史 */
export const ATCODER_SUBMISSIONS_PAGE_LIMIT = 500;

/**
 * 题名与难度资源。托管在 S3 上，**必须带 `Origin` 才回 `ACAO`**——
 * 浏览器请求天然带 `Origin`，但用 curl/Node 复现时会误判为不可跨域。
 */
export const ATCODER_PROBLEMS_RESOURCE =
	"https://kenkoooo.com/atcoder/resources/problems.json";
export const ATCODER_PROBLEM_MODELS_RESOURCE =
	"https://kenkoooo.com/atcoder/resources/problem-models.json";

/**
 * kenkoooo 文档的措辞是"每次访问之间 sleep 超过 1 秒"，取 1.1s 留一点余量。
 * 与 Codeforces 的 2s 不同，这里按"礼貌请求"而非硬限流对待。
 */
export const ATCODER_MIN_INTERVAL_MS = 1100;

/**
 * `result` → 领域判定的映射。
 *
 * 【实测 2026-11-30】实测观测到 7 个（AC/WA/TLE/CE/RE/MLE/WJ），
 * 其余低频值来自 AtCoder 提交列表的状态定义 + kenkoooo 同源数据推断。
 * 表外取值兜底为 `UKE` 并保留原始串。
 */
export const ATCODER_RESULT: Partial<Record<string, Verdict>> = {
	AC: "AC",
	WA: "WA",
	TLE: "TLE",
	MLE: "MLE",
	RE: "RE",
	CE: "CE",
	QLE: "OLE",
	OLE: "OLE",
	IE: "UKE",
};

/**
 * 非终态：等待判题 / 等待重判。
 *
 * 跳过而不落库，理由同 Codeforces：一旦写入，按秒推进的游标会越过它，
 * 最终判定就再也不会被补回。
 */
export const ATCODER_PENDING_RESULTS: ReadonlySet<string> = new Set([
	"WJ",
	"WR",
	"Judging",
]);

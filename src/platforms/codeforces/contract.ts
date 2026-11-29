import type { Verdict } from "../../domain/submission";
import type { AccountPlatform } from "../account";

/** 账号绑定维度用窄类型；Submission.platform 是更宽的 Platform 枚举，赋值时自动兼容 */
export const CODEFORCES_PLATFORM: AccountPlatform = "Codeforces";

/** 官方公开 API，响应带 `Access-Control-Allow-Origin: *`，页面内可直连 */
export const CODEFORCES_API_BASE = "https://codeforces.com/api";

/**
 * 用户资料接口。
 * 【实测 2026-11-30】`handle` 大小写不敏感，且响应回显规范写法
 * （查 `TOURIST` 返回 `handle: "tourist"`），因此规范 ID 应取响应值。
 */
export const CODEFORCES_USER_INFO_PATH = "/user.info";

/** 提交记录接口。`from` 为 1-based 偏移量，按 `id` 降序返回 */
export const CODEFORCES_STATUS_PATH = "/user.status";

/** 官方文档建议的实现节奏：1 次 / 2 秒 */
export const CODEFORCES_MIN_INTERVAL_MS = 2000;

/**
 * 每页条数。
 *
 * 【实测 2026-11-30】`count` 无 10000 上限（`count=50000` 一次拿回 jiangly
 * 全部 11248 条）。这里取 1000 而非最大值，是为了让单页响应体积可控、
 * 且每页之间能插入 2 秒节流，避免长时间无进度反馈。
 */
export const CODEFORCES_PAGE_SIZE = 1000;

/**
 * gym 与正式赛的唯一判定依据。
 * 【实测 2026-11-30】gym 场次 id 全落在 100001–106865，正式赛全落在 1–2293；
 * 与 `problem.type`（那是题面类型）无关。
 */
export const CODEFORCES_GYM_CONTEST_ID_FROM = 100000;

/**
 * `verdict` → 领域判定的映射。
 *
 * 【实测 2026-11-30】官方文档的枚举既不完整（漏 `PRESENTATION_ERROR`）
 * 也不自洽（`WRONG_ANSWER` 重复列出），因此这里必须允许表外取值，
 * 由调用方兜底成 `UKE` 并保留原始串。
 * `PARTIAL` 依赖分数判定，见 fetch.ts 中的规则说明，故不在此表。
 */
export const CODEFORCES_VERDICT: Partial<Record<string, Verdict>> = {
	OK: "AC",
	WRONG_ANSWER: "WA",
	PRESENTATION_ERROR: "WA",
	COMPILATION_ERROR: "CE",
	RUNTIME_ERROR: "RE",
	CRASHED: "RE",
	TIME_LIMIT_EXCEEDED: "TLE",
	IDLENESS_LIMIT_EXCEEDED: "TLE",
	MEMORY_LIMIT_EXCEEDED: "MLE",
	CHALLENGED: "WA",
	SKIPPED: "NAC",
	REJECTED: "NAC",
	SECURITY_VIOLATED: "NAC",
	FAILED: "UKE",
	INPUT_PREPARATION_CRASHED: "UKE",
};

/**
 * 非终态判定：判题中 / 尚未开始判题。
 *
 * 这些记录不能落库——一旦以"最大 id"的身份写入，增量游标就会越过它，
 * 导致最终判定永远不会被补回。跳过它们，下次同步会重新拿到。
 */
export const CODEFORCES_PENDING_VERDICTS: ReadonlySet<string> = new Set([
	"TESTING",
	"SUBMITTED",
]);

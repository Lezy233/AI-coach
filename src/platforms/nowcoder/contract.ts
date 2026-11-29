import type { Platform } from "../../domain/platform";

/**
 * 牛客提交记录抓取（扩展内 DOM）。
 *
 * 契约依据 docs/oj-api-contract/nowcoder.md（2026-11-30 实测）：
 * - 全站不回显 `access-control-allow-origin`，页面内直连被浏览器拦截；
 * - 个人全量历史走 `/acm/contest/profile/{uid}/practice-coding`，
 *   **匿名可读**、含比赛提交、`submissionId` 严格降序；
 * - `pageSize` 有效上限 200，`300/500/1000` 返回 **0 行而非报错**
 *   → 越界必须当成"参数非法"而不是"没有数据"。
 */

export const NOWCODER_PLATFORM: Platform = "NowCoder";

export const NOWCODER_ORIGIN = "https://ac.nowcoder.com";

/** 个人全量提交档案（服务端渲染 HTML） */
export function nowCoderPracticePath(uid: string): string {
	return `/acm/contest/profile/${encodeURIComponent(uid)}/practice-coding`;
}

/** 【实测 2026-11-30】200 是有效上限；超过会返回空表 */
export const NOWCODER_PAGE_SIZE = 200;

/**
 * 【实测 2026-11-30】`page` 越界同样被钳制（`page=99&pageSize=10` 返回末页 2 行），
 * 因此除了"短页"还要比对首行 id。
 */
export const NOWCODER_PAGE_DELAY_MS = 300;

/** 安全阀：200 条/页，100 页 = 2 万条 */
export const NOWCODER_MAX_PAGES = 100;

/**
 * 表头九列，用于解析前校验页面结构。
 * 【实测 2026-11-30】该页无任何 `data-*` 属性，纯靠 `textContent`，
 * 改版风险高于其他平台，因此必须"表头失配即报错"而不是静默丢弃。
 */
export const NOWCODER_HEADER_HINTS = ["运行ID", "运行结果", "提交时间"] as const;

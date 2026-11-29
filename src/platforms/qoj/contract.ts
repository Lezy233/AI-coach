import type { Platform } from "../../domain/platform";

/**
 * QOJ 提交记录抓取（扩展内 DOM）。
 *
 * 契约依据 docs/oj-api-contract/qoj.md（2026-11-30 实测）：
 * - `/api` 是 ICPC Contest API，**不存在用户维度提交端点**（`/api/user.status` → 404），
 *   且预检 `OPTIONS` 返回 404 无 CORS 头 → 页面内直连彻底不可行；
 * - 唯一通道是同源 HTML `/submissions?submitter={handle}&page={n}`，
 *   必须在 content script 内读 DOM（Cloudflare 的放行依据是 `cf_clearance` cookie，
 *   background fetch 也拿不到）。
 */

export const QOJ_PLATFORM: Platform = "QOJ";

export const QOJ_ORIGIN = "https://qoj.ac";

export const QOJ_SUBMISSIONS_PATH = "/submissions";

/**
 * 固定 10 条/页。
 * 【实测 2026-11-30】`per_page` / `page_size` / `count` 三个参数全部被忽略。
 */
export const QOJ_PAGE_SIZE = 10;

/**
 * 【实测 2026-11-30】`page` 超过末页不会返回空表，而是**重复返回末页**
 * （page=3/4/99 返回同一批），因此终止条件不能只依赖"空页"。
 */
export const QOJ_PAGE_DELAY_MS = 250;

/**
 * 安全阀：10 条/页，300 页 = 3000 条。
 * QOJ 的提交页没有"总数"信息，只能靠页数上限兜住异常情况。
 */
export const QOJ_MAX_PAGES = 300;

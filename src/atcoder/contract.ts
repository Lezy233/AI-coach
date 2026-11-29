import type { AccountPlatform } from "../domain/account";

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

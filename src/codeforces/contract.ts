import type { AccountPlatform } from "../domain/account";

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

/** 官方文档建议的实现节奏：1 次 / 2 秒。本模块每次校验只发 1 个请求，无需额外节流 */
export const CODEFORCES_MIN_INTERVAL_MS = 2000;

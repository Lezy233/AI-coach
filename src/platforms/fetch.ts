import type { Platform } from "../domain/platform";
import type { Submission } from "../domain/submission";
import { fetchAtCoderSubmissions } from "./atcoder/fetch";
import { fetchCodeforcesSubmissions } from "./codeforces/fetch";
import {
	PlatformFetchError,
	type PlatformFetchOptions,
	type PlatformFetchResult,
} from "./fetch-types";

/**
 * 平台提交记录抓取的统一入口。
 *
 * 只覆盖**能在页面内跨域直连**的平台：
 * - Codeforces ✅ 官方公开 API；
 * - AtCoder ✅ 经第三方 kenkoooo。
 *
 * 洛谷不在其中：`/record/list` 依赖同源登录态与 `x-lentille-request` 头，
 * 只能由浏览器扩展在洛谷页面内抓取后导出 JSON 导入（见 platforms/luogu/fetch.ts）。
 * QOJ 与牛客同理不可行，结论见 docs/oj-api-contract/。
 */

export const FETCHABLE_PLATFORMS = ["Codeforces", "AtCoder"] as const;

export type FetchablePlatform = (typeof FETCHABLE_PLATFORMS)[number];

const fetchableSet: ReadonlySet<string> = new Set(FETCHABLE_PLATFORMS);

export function isFetchablePlatform(value: unknown): value is FetchablePlatform {
	return typeof value === "string" && fetchableSet.has(value);
}

/**
 * 平台族。
 *
 * 一次 Codeforces 同步可能同时写入 `Codeforces` 与 `CFGym` 两种 `platform`，
 * 因此"本地已有记录"和"待写入范围"都必须按族处理，否则 gym 提交会被
 * 重复计算或被游标漏掉。
 */
export function platformFamily(platform: FetchablePlatform): readonly Platform[] {
	return platform === "Codeforces" ? ["Codeforces", "CFGym"] : ["AtCoder"];
}

/** 从全库提交中挑出属于该平台族的记录，用于推导增量游标 */
export function knownSubmissions(
	platform: FetchablePlatform,
	all: readonly Submission[],
): Submission[] {
	const family = platformFamily(platform);

	return all.filter((submission) => family.includes(submission.platform));
}

export async function fetchPlatformSubmissions(
	platform: FetchablePlatform,
	handle: string,
	options: PlatformFetchOptions = {},
): Promise<PlatformFetchResult> {
	if (handle.trim() === "") {
		throw new PlatformFetchError("not-found", "账号标识为空，请先完成账号绑定。");
	}

	if (platform === "Codeforces") {
		return fetchCodeforcesSubmissions(handle, options);
	}

	return fetchAtCoderSubmissions(handle, options);
}

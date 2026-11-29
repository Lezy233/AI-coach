import type { Submission } from "../domain/submission";
import type { ExportSource } from "../platforms/bundle";
import type { DomScrapeProgress } from "../platforms/dom";
import { fetchSubmissions as fetchLuoguSubmissions } from "../platforms/luogu/fetch";
import { fetchNowCoderSubmissions } from "../platforms/nowcoder/fetch";
import { fetchQojSubmissions } from "../platforms/qoj/fetch";

/**
 * 扩展的站点适配层。
 *
 * 三个平台的采集方式不同，但面板与导出流程完全一致，因此面板只面向本接口：
 * - 洛谷：同源 `/record/list`（登录态 + `x-lentille-request` 头），返回 JSON；
 * - QOJ：同源 `/submissions?submitter=`，HTML + Cloudflare cookie，只能读 DOM；
 * - 牛客：同源 `/acm/contest/profile/{uid}/practice-coding`，HTML，匿名可读。
 */

export type SiteFetchOptions = {
	signal?: AbortSignal;
	onProgress?: (progress: DomScrapeProgress) => void;
};

export type ExtensionSite = {
	source: ExportSource;
	/** 站点展示名，用于标题与错误文案 */
	label: string;
	/** 输入框标签 */
	fieldLabel: string;
	placeholder: string;
	/** 采集目标是否为纯数字（决定 input 的 inputMode） */
	numeric: boolean;
	hint: string;
	/** 从当前页面地址推断采集目标；推断不到返回空串 */
	targetFromLocation(location: Location): string;
	/** 校验并规范化用户输入；非法返回 null */
	normalizeTarget(raw: string): string | null;
	fetch(target: string, options: SiteFetchOptions): Promise<Submission[]>;
};

function firstMatch(text: string, pattern: RegExp): string {
	return pattern.exec(text)?.[1] ?? "";
}

const luoguSite: ExtensionSite = {
	source: "luogu",
	label: "洛谷",
	fieldLabel: "洛谷 UID",
	placeholder: "填写洛谷用户编号，例如：10086",
	numeric: true,
	hint: "需在洛谷登录状态下抓取；数据只经本机浏览器，不上传服务器。",
	targetFromLocation: (location) => firstMatch(location.pathname, /^\/user\/(\d+)(?:\/|$)/),
	normalizeTarget: (raw) => (/^\d+$/.test(raw) && Number(raw) > 0 ? String(Number(raw)) : null),
	fetch: (target, { signal, onProgress }) =>
		fetchLuoguSubmissions(Number(target), {
			signal,
			// 洛谷的进度自带总数，没有页码概念
			onProgress: ({ fetched, total }) => {
				onProgress?.({ fetched, page: 0, total });
			},
		}),
};

const qojSite: ExtensionSite = {
	source: "qoj",
	label: "QOJ",
	fieldLabel: "QOJ 用户名",
	placeholder: "填写 QOJ 用户名，例如：Lezy233",
	numeric: false,
	hint: "QOJ 无公开提交接口，这里直接读取提交页表格（10 条/页）。会继承当前浏览器的 Cloudflare 校验与登录态。",
	targetFromLocation: (location) => {
		const submitter = new URLSearchParams(location.search).get("submitter");

		if (submitter !== null && submitter.trim() !== "") {
			return submitter.trim();
		}

		return firstMatch(location.pathname, /^\/user\/profile\/([^/]+)/);
	},
	normalizeTarget: (raw) => {
		const trimmed = raw.trim();

		return trimmed === "" || trimmed.length > 64 ? null : trimmed;
	},
	fetch: (target, { signal, onProgress }) => fetchQojSubmissions(target, { signal, onProgress }),
};

const nowCoderSite: ExtensionSite = {
	source: "nowcoder",
	label: "牛客",
	fieldLabel: "牛客 UID",
	placeholder: "填写牛客用户编号，例如：62116790",
	numeric: true,
	hint: "牛客全站无 CORS 头，只能由扩展读取个人提交档案。团队赛（如暑期多校）提交记在队伍维度，个人档案不含。",
	targetFromLocation: (location) =>
		firstMatch(location.pathname, /^\/acm\/contest\/profile\/(\d+)/),
	normalizeTarget: (raw) => (/^\d+$/.test(raw) ? raw : null),
	fetch: (target, { signal, onProgress }) =>
		fetchNowCoderSubmissions(target, { signal, onProgress }),
};

export const SITES: readonly ExtensionSite[] = [luoguSite, qojSite, nowCoderSite];

/**
 * 按 hostname 选择站点适配器。
 *
 * 用 hostname 的**后缀**匹配：洛谷与牛客都有多个子域（www / ac），
 * 这样编辑 manifest 的 matches 时不必逐个同步枚举。
 */
export function pickSite(location: Location): ExtensionSite | undefined {
	const host = location.hostname;

	if (host === "qoj.ac" || host.endsWith(".qoj.ac")) {
		return qojSite;
	}

	if (host === "nowcoder.com" || host.endsWith(".nowcoder.com")) {
		return nowCoderSite;
	}

	if (host === "luogu.com.cn" || host.endsWith(".luogu.com.cn")) {
		return luoguSite;
	}

	return undefined;
}

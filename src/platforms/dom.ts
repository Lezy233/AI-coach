/**
 * 扩展内 DOM 抓取的共用底座。
 *
 * QOJ 与牛客都无法跨域直连（无 ACAO / 预检失败），唯一通道是在 content script 里
 * 请求服务端渲染的 HTML 再解析 DOM。因此这里只提供"取 HTML + 解析成 Document"，
 * 站点专属的行契约留在各自的 parse 里。
 */

export type DomScrapeProgress = {
	/** 已收集到的记录条数 */
	fetched: number;
	/** 已请求的页数（1-based） */
	page: number;
	/** 站点声明的总数；QOJ 没有这个信息，恒为 null */
	total: number | null;
};

export type DomScrapeOptions = {
	/** 便于测试注入；默认用全局 fetch */
	fetchImpl?: typeof fetch;
	signal?: AbortSignal;
	onProgress?: (progress: DomScrapeProgress) => void;
	/** 站点根；默认取当前页面 origin（content script 内即目标站点） */
	baseUrl?: string;
	/** 覆盖页间延时（毫秒），测试传 0 */
	minIntervalMs?: number;
	maxPages?: number;
};

/** 当前页面 origin；非浏览器环境返回空串，由调用方回落到站点常量 */
export function currentOrigin(): string {
	return typeof window === "undefined" ? "" : window.location.origin;
}

export type HtmlRequestOptions = {
	label: string;
	fetchImpl?: typeof fetch;
	signal?: AbortSignal;
};

/**
 * 取一页 HTML。
 *
 * `credentials: "include"` 是刻意的：QOJ 的 Cloudflare 放行依据是 `cf_clearance`
 * cookie，不带凭证会直接 403。
 */
export async function requestHtml(
	url: string,
	options: HtmlRequestOptions,
): Promise<string> {
	const doFetch = options.fetchImpl ?? fetch;

	let response: Response;

	try {
		response = await doFetch(url, {
			credentials: "include",
			signal: options.signal,
		});
	} catch (error) {
		if (error instanceof Error && error.name === "AbortError") {
			throw error;
		}

		throw new Error(`无法访问 ${options.label}，请检查网络后重试。`, { cause: error });
	}

	if (!response.ok) {
		throw new Error(
			`${options.label} 返回 HTTP ${String(response.status)}，` +
				"请确认已登录并通过站点人机校验后重试。",
		);
	}

	return response.text();
}

export function parseHtmlDocument(html: string): Document {
	return new DOMParser().parseFromString(html, "text/html");
}

/** 归一化单元格文本：折叠空白，去掉不间断空格 */
export function cellText(element: Element | null | undefined): string {
	return (element?.textContent ?? "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

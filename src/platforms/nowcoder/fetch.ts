import type { Submission } from "../../domain/submission";
import {
	currentOrigin,
	parseHtmlDocument,
	requestHtml,
	type DomScrapeOptions,
} from "../dom";
import { sleep } from "../http";
import {
	NOWCODER_MAX_PAGES,
	NOWCODER_ORIGIN,
	NOWCODER_PAGE_DELAY_MS,
	NOWCODER_PAGE_SIZE,
	nowCoderPracticePath,
} from "./contract";
import { parseNowCoderSubmissions, readNowCoderTotal } from "./parse";

/**
 * 逐页抓取牛客的个人全量提交档案。
 *
 * 终止条件三路并联：
 * 1. 本页不足 200 行（正常末页）；
 * 2. 本页首行 id 与上页相同（页码越界的钳制特征）；
 * 3. `page * 200 >= 页面声明的总提交数`（最可靠的一路，总数来自「N 次提交」文本）。
 */
export async function fetchNowCoderSubmissions(
	uid: string,
	options: DomScrapeOptions = {},
): Promise<Submission[]> {
	const origin = currentOrigin();
	const baseUrl = options.baseUrl ?? (origin === "" ? NOWCODER_ORIGIN : origin);
	const interval = options.minIntervalMs ?? NOWCODER_PAGE_DELAY_MS;
	const maxPages = options.maxPages ?? NOWCODER_MAX_PAGES;
	const trimmed = uid.trim();

	if (!/^\d+$/.test(trimmed)) {
		throw new Error("牛客 uid 必须是纯数字，可从个人主页地址 /acm/contest/profile/{uid}/ 中取得。");
	}

	const path = nowCoderPracticePath(trimmed);
	const submissions: Submission[] = [];
	const seen = new Set<number>();

	let total: number | null = null;
	let previousFirstId: number | undefined;

	for (let page = 1; page <= maxPages; page += 1) {
		if (page > 1) {
			await sleep(interval, options.signal);
		}

		const url =
			`${baseUrl}${path}` +
			`?&pageSize=${String(NOWCODER_PAGE_SIZE)}` +
			"&search=&statusTypeFilter=-1&languageFilter=-1" +
			"&languageCategoryFilter=-1&languageKey=&orderType=DESC" +
			`&page=${String(page)}`;

		const html = await requestHtml(url, {
			label: "牛客提交档案",
			fetchImpl: options.fetchImpl,
			signal: options.signal,
		});

		const document = parseHtmlDocument(html);

		if (total === null) {
			total = readNowCoderTotal(document);
		}

		// 总数为 0 时页面仍会渲染表格骨架，这里直接收尾，避免把"无数据"报成结构异常
		if (total === 0) {
			break;
		}

		const rows = parseNowCoderSubmissions(document);

		if (rows.length === 0) {
			break;
		}

		if (previousFirstId !== undefined && rows[0].submitId === previousFirstId) {
			break;
		}

		for (const row of rows) {
			if (seen.has(row.submitId)) {
				continue;
			}

			seen.add(row.submitId);
			submissions.push(row);
		}

		options.onProgress?.({ fetched: submissions.length, page, total });

		if (rows.length < NOWCODER_PAGE_SIZE) {
			break;
		}

		if (total !== null && page * NOWCODER_PAGE_SIZE >= total) {
			break;
		}

		previousFirstId = rows[0].submitId;
	}

	return submissions;
}

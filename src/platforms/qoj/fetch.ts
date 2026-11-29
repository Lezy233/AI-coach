import type { Submission } from "../../domain/submission";
import {
	currentOrigin,
	parseHtmlDocument,
	requestHtml,
	type DomScrapeOptions,
} from "../dom";
import { sleep } from "../http";
import {
	QOJ_MAX_PAGES,
	QOJ_ORIGIN,
	QOJ_PAGE_DELAY_MS,
	QOJ_PAGE_SIZE,
	QOJ_SUBMISSIONS_PATH,
} from "./contract";
import { parseQojSubmissions } from "./parse";

/**
 * 逐页抓取 QOJ 的个人提交列表。
 *
 * 两个终止条件缺一不可：
 * 1. 本页不足 10 条（正常末页）；
 * 2. 本页首条 id 与上一页首条相同 —— 页码越界时服务端**重复返回末页**，
 *    若只有条件 1，恰好满页的末页会陷入死循环并把同一页反复计入。
 */
export async function fetchQojSubmissions(
	handle: string,
	options: DomScrapeOptions = {},
): Promise<Submission[]> {
	const origin = currentOrigin();
	const baseUrl = options.baseUrl ?? (origin === "" ? QOJ_ORIGIN : origin);
	const interval = options.minIntervalMs ?? QOJ_PAGE_DELAY_MS;
	const maxPages = options.maxPages ?? QOJ_MAX_PAGES;
	const trimmed = handle.trim();

	if (trimmed === "") {
		throw new Error("请先填写 QOJ 用户名。");
	}

	const submissions: Submission[] = [];
	const seen = new Set<number>();

	let previousFirstId: number | undefined;

	for (let page = 1; page <= maxPages; page += 1) {
		if (page > 1) {
			await sleep(interval, options.signal);
		}

		const url =
			`${baseUrl}${QOJ_SUBMISSIONS_PATH}` +
			`?submitter=${encodeURIComponent(trimmed)}&page=${String(page)}`;

		const html = await requestHtml(url, {
			label: "QOJ 提交页",
			fetchImpl: options.fetchImpl,
			signal: options.signal,
		});

		const rows = parseQojSubmissions(parseHtmlDocument(html));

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

		options.onProgress?.({ fetched: submissions.length, page, total: null });

		if (rows.length < QOJ_PAGE_SIZE) {
			break;
		}

		previousFirstId = rows[0].submitId;
	}

	return submissions;
}

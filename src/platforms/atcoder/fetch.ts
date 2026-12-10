import type { Submission, Verdict } from "../../domain/submission";
import {
	MAX_PAGES_PER_SYNC,
	PlatformFetchError,
	type PlatformFetchOptions,
	type PlatformFetchResult,
} from "../fetch-types";
import { isInteger, isObject, readNumber, readString, type UnknownRecord } from "../guards";
import { requestJson, sleep } from "../http";
import {
	ATCODER_API_BASE,
	ATCODER_MIN_INTERVAL_MS,
	ATCODER_PENDING_RESULTS,
	ATCODER_RESULT,
	ATCODER_SUBMISSIONS_PAGE_LIMIT,
	ATCODER_SUBMISSIONS_PATH,
} from "./contract";
import { loadAtCoderProblemMetadata } from "./metadata";

/**
 * AtCoder 提交记录抓取（经 kenkoooo）。
 *
 * 契约依据 docs/oj-api-contract/atcoder.md（2026-11-30 实测）：
 * - `user/submissions?user=&from_second=`，按 `epoch_second` **升序**，单页上限 500；
 * - `from_second` 语义为 **`>=`（含边界）**，因此翻页必然重取边界记录，需按 `id` 去重；
 * - 数据滞后 99–221 秒，属分钟级批处理，不适合"提交后立即刷新"；
 * - 官方 `atcoder.jp` 无个人提交接口且提交页对未登录用户 302，故只能走第三方。
 */

function bad(message: string): PlatformFetchError {
	return new PlatformFetchError(
		"bad-response",
		`AtCoder 数据服务响应结构异常：${message}`,
	);
}

/** 本地增量游标 = 本地已有记录的**最大秒级时间**；无记录时为 0 */
export function atCoderCursor(known: readonly Submission[]): number {
	let cursor = 0;

	for (const submission of known) {
		const second = Math.floor(submission.submitTime.getTime() / 1000);

		if (Number.isFinite(second) && second > cursor) {
			cursor = second;
		}
	}

	return cursor;
}

async function fetchPage(
	user: string,
	fromSecond: number,
	options: PlatformFetchOptions,
): Promise<unknown[]> {
	const url =
		`${ATCODER_API_BASE}${ATCODER_SUBMISSIONS_PATH}` +
		`?user=${encodeURIComponent(user)}` +
		`&from_second=${String(fromSecond)}`;

	const response = await requestJson(url, {
		label: "AtCoder 数据服务",
		fetchImpl: options.fetchImpl,
		signal: options.signal,
	});

	if (response.kind === "failure") {
		throw new PlatformFetchError(response.reason, response.message);
	}

	if (response.status === 404) {
		throw new PlatformFetchError(
			"not-found",
			"AtCoder 数据服务查不到该用户，请确认用户名。",
		);
	}

	if (response.status !== 200) {
		throw new PlatformFetchError(
			"network",
			`AtCoder 数据服务返回 HTTP ${String(response.status)}，请稍后重试。`,
		);
	}

	if (!Array.isArray(response.payload)) {
		throw bad("响应不是数组（该接口返回裸数组，无信封）");
	}

	return response.payload;
}

type RawItem = {
	record: UnknownRecord;
	id: number;
	epochSecond: number;
};

function readItem(raw: unknown): RawItem {
	if (!isObject(raw)) {
		throw bad("响应元素不是对象");
	}

	const id = readNumber(raw, "id");
	const epochSecond = readNumber(raw, "epoch_second");

	if (id === null || !isInteger(id) || epochSecond === null) {
		throw bad("提交记录缺少合法的 id / epoch_second");
	}

	return { record: raw, id, epochSecond };
}

type ParsedItem =
	| { kind: "submission"; submission: Submission }
	/** 等待判题 / 等待重判：不落库，留待下次同步 */
	| { kind: "pending" };

function toVerdict(raw: string): Verdict {
	return ATCODER_RESULT[raw] ?? "UKE";
}

function parseItem(item: RawItem): ParsedItem {
	const result = readString(item.record, "result");

	if (result === null) {
		throw bad(`提交 ${String(item.id)} 缺少 result`);
	}

	if (ATCODER_PENDING_RESULTS.has(result)) {
		return { kind: "pending" };
	}

	const problemId = readString(item.record, "problem_id");

	if (problemId === null) {
		throw bad(`提交 ${String(item.id)} 缺少 problem_id`);
	}

	const contestId = readString(item.record, "contest_id");
	// 【实测 2026-11-30】`point` 恒有值（CE 也是 0.0，是"零分"而不是"未知"）；
	// 仍按可空处理，避免平台改版时整批抓取失败
	const point = readNumber(item.record, "point");

	return {
		kind: "submission",
		submission: {
			platform: "AtCoder",
			submitId: item.id,
			submitTime: new Date(item.epochSecond * 1000),
			submitStatus: toVerdict(result),
			submitScore: point,
			submitContest: contestId === null ? null : { contestId },
			problem: {
				platform: "AtCoder",
				id: problemId,
				// 抓取时先落题目 id；题名与难度在收尾时按资源表补全
				name: problemId,
				difficulty: null,
				// AtCoder 没有标签概念，kenkoooo 的资源表也不提供
				tags: [],
			},
			metrics: {
				// 契约 §2：language 是展示串，如 "C++ 20 (gcc 12.2)"
				language: readString(item.record, "language"),
				// 契约标注 execution_time 可空：实测 CE 记录为 null，500 条中 5 条为 null
				timeMs: readNumber(item.record, "execution_time"),
				// kenkoooo 的提交列表不提供内存占用
				memoryKb: null,
				// 契约 §2：length 是源码字节数
				codeLength: readNumber(item.record, "length"),
			},
		},
	};
}

export async function fetchAtCoderSubmissions(
	user: string,
	options: PlatformFetchOptions = {},
): Promise<PlatformFetchResult> {
	const known = options.known ?? [];
	const cursor = atCoderCursor(known);
	const interval = options.minIntervalMs ?? ATCODER_MIN_INTERVAL_MS;
	const seen = new Set<number>();

	for (const submission of known) {
		seen.add(submission.submitId);
	}

	const submissions: Submission[] = [];

	let pendingSkipped = 0;
	let overlapped = false;
	let pages = 0;
	let fromSecond = cursor;

	while (true) {
		if (pages >= MAX_PAGES_PER_SYNC) {
			throw new PlatformFetchError(
				"bad-response",
				`AtCoder 数据服务已请求 ${String(pages)} 页仍未结束，疑似分页契约变更。`,
			);
		}

		if (pages > 0) {
			await sleep(interval, options.signal);
		}

		pages += 1;

		const items = await fetchPage(user, fromSecond, options);

		if (items.length === 0) {
			break;
		}

		let lastSecond = fromSecond;

		for (const raw of items) {
			const item = readItem(raw);

			if (item.epochSecond > lastSecond) {
				lastSecond = item.epochSecond;
			}

			// from_second 含边界 → 每页都会重取边界那批记录
			if (seen.has(item.id)) {
				overlapped = true;
				continue;
			}

			seen.add(item.id);

			const parsed = parseItem(item);

			if (parsed.kind === "pending") {
				pendingSkipped += 1;
				continue;
			}

			submissions.push(parsed.submission);
		}

		options.onProgress?.({
			fetched: submissions.length,
			page: pages,
			pendingSkipped,
		});

		// 不足一页即已到最新；等于上限才需要继续推进游标
		if (items.length < ATCODER_SUBMISSIONS_PAGE_LIMIT) {
			break;
		}

		// 同一秒内提交数超过单页上限时秒级游标无法推进，只能就此收手，
		// 否则会无限重复同一页
		if (lastSecond === fromSecond) {
			break;
		}

		fromSecond = lastSecond;
	}

	if (submissions.length > 0 && options.withProblemMetadata !== false) {
		const metadata = await loadAtCoderProblemMetadata({
			fetchImpl: options.fetchImpl,
			signal: options.signal,
		});

		if (metadata !== null) {
			for (const submission of submissions) {
				const entry = metadata.get(submission.problem.id);

				if (entry === undefined) {
					continue;
				}

				submission.problem.name = entry.name;
				submission.problem.difficulty = entry.difficulty;
			}
		}
	}

	return {
		submissions,
		pendingSkipped,
		// 出现过"本地已有 id"即说明本次是从已知边界往回扫，增量正常收敛
		reachedKnown: overlapped,
		pages,
	};
}

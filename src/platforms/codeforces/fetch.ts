import type { Platform } from "../../domain/platform";
import type { Submission, Verdict } from "../../domain/submission";
import {
	MAX_PAGES_PER_SYNC,
	PlatformFetchError,
	type PlatformFetchOptions,
	type PlatformFetchResult,
} from "../fetch-types";
import { isInteger, isObject, readNumber, readString } from "../guards";
import { requestJson, sleep } from "../http";
import {
	CODEFORCES_API_BASE,
	CODEFORCES_GYM_CONTEST_ID_FROM,
	CODEFORCES_MIN_INTERVAL_MS,
	CODEFORCES_PAGE_SIZE,
	CODEFORCES_PENDING_VERDICTS,
	CODEFORCES_STATUS_PATH,
	CODEFORCES_VERDICT,
} from "./contract";

/**
 * Codeforces 提交记录抓取。
 *
 * 契约依据 docs/oj-api-contract/codeforces.md（2026-11-30 实测）：
 * - `user.status?handle=&from=&count=`，`from` 为 **1-based** 偏移，按 `id` 降序；
 * - 匿名可读、`ACAO: *`、无预检，错误响应同样带 CORS 头；
 * - 越界 `from` 返回**空数组且 `status: OK`**，不能用错误码判断结束；
 * - 限速 1 次 / 2 秒，超限是 `status: FAILED` + `Call limit exceeded`（HTTP 200 信封）。
 */

function bad(message: string): PlatformFetchError {
	return new PlatformFetchError(
		"bad-response",
		`Codeforces 响应结构异常：${message}`,
	);
}

/** 本地增量游标 = 本地已有记录的最大 `submitId`；无记录时为 0 */
export function codeforcesCursor(known: readonly Submission[]): number {
	let cursor = 0;

	for (const submission of known) {
		if (submission.submitId > cursor) {
			cursor = submission.submitId;
		}
	}

	return cursor;
}

/** 解析 `{ status, comment, result }` 信封，返回 `result` 数组 */
function readEnvelope(payload: unknown): unknown[] {
	if (!isObject(payload)) {
		throw bad("响应不是 JSON 对象");
	}

	const status = payload.status;

	if (status === "FAILED") {
		const comment = readString(payload, "comment") ?? "平台未说明原因";

		if (/call limit exceeded/i.test(comment)) {
			throw new PlatformFetchError(
				"rate-limited",
				`Codeforces 限流：${comment}。请等待一会儿再同步。`,
			);
		}

		if (/not found/i.test(comment)) {
			throw new PlatformFetchError(
				"not-found",
				`Codeforces 查不到该用户（${comment}）。`,
			);
		}

		throw new PlatformFetchError(
			"bad-response",
			`Codeforces 拒绝了请求：${comment}`,
		);
	}

	if (status !== "OK") {
		throw bad(`未知 status：${String(status)}`);
	}

	if (!Array.isArray(payload.result)) {
		throw bad("result 不是数组");
	}

	return payload.result;
}

async function fetchPage(
	handle: string,
	offset: number,
	options: PlatformFetchOptions,
): Promise<unknown[]> {
	const url =
		`${CODEFORCES_API_BASE}${CODEFORCES_STATUS_PATH}` +
		`?handle=${encodeURIComponent(handle)}` +
		`&from=${String(offset)}` +
		`&count=${String(CODEFORCES_PAGE_SIZE)}`;

	const response = await requestJson(url, {
		label: "Codeforces",
		fetchImpl: options.fetchImpl,
		signal: options.signal,
	});

	if (response.kind === "failure") {
		throw new PlatformFetchError(response.reason, response.message);
	}

	// 非 200 且拿不到 JSON，说明是网关/Cloudflare 层的问题，而非业务错误信封
	if (response.payload === null && response.status !== 200) {
		throw new PlatformFetchError(
			"network",
			`Codeforces 返回 HTTP ${String(response.status)}，请稍后重试。`,
		);
	}

	return readEnvelope(response.payload);
}

function readSubmitId(raw: unknown): number {
	if (!isObject(raw)) {
		throw bad("result 元素不是对象");
	}

	const id = readNumber(raw, "id");

	if (id === null || !isInteger(id)) {
		throw bad("提交记录缺少合法的 id");
	}

	return id;
}

/**
 * 原始 `verdict` 转译为领域判定。
 *
 * `PARTIAL` 不在映射表里：它表示"拿到部分分但未通过全部测试"，
 * 需要看分数——有正分落 `NAC`（部分分），0 分等价 `WA`，缺分数则无法判定。
 */
function toVerdict(raw: string, score: number | null): Verdict {
	if (raw === "PARTIAL") {
		if (score === null) {
			return "UKE";
		}

		return score > 0 ? "NAC" : "WA";
	}

	return CODEFORCES_VERDICT[raw] ?? "UKE";
}

/**
 * 读 `problem.tags`。
 *
 * 契约里这是必填的 `string[]`，gym 题常为空数组；缺失或类型不符一律归一为空数组——
 * 标签只影响统计视图，缺了不该让整条提交记录解析失败。
 */
function readProblemTags(problem: Record<string, unknown>): string[] {
	const tags = problem.tags;

	if (!Array.isArray(tags)) {
		return [];
	}

	return tags.filter((tag): tag is string => typeof tag === "string" && tag !== "");
}

function readContest(raw: Record<string, unknown>): Record<string, unknown> | null {
	const author = raw.author;

	if (!isObject(author)) {
		return null;
	}

	const contest: Record<string, unknown> = {};

	const contestId = readNumber(raw, "contestId");

	if (contestId !== null) {
		contest.contestId = contestId;
	}

	const participantType = readString(author, "participantType");

	if (participantType !== null) {
		contest.participantType = participantType;
	}

	return Object.keys(contest).length > 0 ? contest : null;
}

/**
 * 字节 → KB。
 *
 * 领域模型统一用 KB（洛谷、牛客原生就是 KB），因此 Codeforces 的字节数必须换算。
 * 取整而非保留小数：内存占用本身是量级指标，1.5KB 的精度没有意义，
 * 还会让统计里的分位数出现无意义的长小数。
 */
function toKilobytes(bytes: number | null): number | null {
	return bytes === null ? null : Math.round(bytes / 1024);
}

type ParsedStatus =
	| { kind: "submission"; submission: Submission }
	/** 判题中 / 尚未开始判题：不落库，留待下次同步 */
	| { kind: "pending" };

function parseStatusItem(raw: unknown, id: number): ParsedStatus {
	if (!isObject(raw)) {
		throw bad("result 元素不是对象");
	}

	// 【实测 2026-11-30】文档标注 verdict 为 "Can be absent"，缺失即尚未判定
	const verdict = readString(raw, "verdict");

	if (verdict === null || CODEFORCES_PENDING_VERDICTS.has(verdict)) {
		return { kind: "pending" };
	}

	const creationTimeSeconds = readNumber(raw, "creationTimeSeconds");

	if (creationTimeSeconds === null) {
		throw bad(`提交 ${String(id)} 缺少 creationTimeSeconds`);
	}

	const problem = raw.problem;

	if (!isObject(problem)) {
		throw bad(`提交 ${String(id)} 缺少 problem`);
	}

	const index = readString(problem, "index");
	const name = readString(problem, "name");

	if (index === null || name === null) {
		throw bad(`提交 ${String(id)} 的 problem 缺少 index / name`);
	}

	// 顶层 contestId 与 problem.contestId 实测始终一致（5519/5519），
	// 但 acmsguru 等题库只有 problemsetName，因此两处都要看
	const contestId = readNumber(raw, "contestId") ?? readNumber(problem, "contestId");
	const problemsetName = readString(problem, "problemsetName");

	let problemId: string;

	if (contestId !== null) {
		problemId = `${String(contestId)}${index}`;
	} else if (problemsetName !== null) {
		problemId = `${problemsetName}${index}`;
	} else {
		throw bad(`提交 ${String(id)} 的题目既无 contestId 也无 problemsetName`);
	}

	// gym 的唯一判定依据是 contestId 区间，与 problem.type 无关
	const platform: Platform =
		contestId !== null && contestId >= CODEFORCES_GYM_CONTEST_ID_FROM
			? "CFGym"
			: "Codeforces";

	const score = readNumber(raw, "points");

	return {
		kind: "submission",
		submission: {
			platform,
			submitId: id,
			submitTime: new Date(creationTimeSeconds * 1000),
			submitStatus: toVerdict(verdict, score),
			submitScore: score,
			submitContest: readContest(raw),
			problem: {
				platform,
				id: problemId,
				name,
				difficulty: readNumber(problem, "rating"),
				tags: readProblemTags(problem),
			},
			metrics: {
				// 契约标注为展示串而非稳定枚举（形如 "C++23 (GCC 14-64, msys2)"），
				// 原样保留：编译器版本本身有诊断价值
				language: readString(raw, "programmingLanguage"),
				timeMs: readNumber(raw, "timeConsumedMillis"),
				// 契约 §2：memoryConsumedBytes 单位是**字节**，领域模型统一用 KB
				memoryKb: toKilobytes(readNumber(raw, "memoryConsumedBytes")),
				// Codeforces 列表层不提供源码长度
				codeLength: null,
			},
		},
	};
}

export async function fetchCodeforcesSubmissions(
	handle: string,
	options: PlatformFetchOptions = {},
): Promise<PlatformFetchResult> {
	const cursor = codeforcesCursor(options.known ?? []);
	const interval = options.minIntervalMs ?? CODEFORCES_MIN_INTERVAL_MS;
	const submissions: Submission[] = [];

	let pendingSkipped = 0;
	let reachedKnown = false;
	let pages = 0;
	let offset = 1;

	while (true) {
		if (pages >= MAX_PAGES_PER_SYNC) {
			throw new PlatformFetchError(
				"bad-response",
				`Codeforces 已请求 ${String(pages)} 页仍未结束，疑似分页契约变更。`,
			);
		}

		if (pages > 0) {
			await sleep(interval, options.signal);
		}

		pages += 1;

		const items = await fetchPage(handle, offset, options);

		// 越界返回空数组且 status: OK —— 这是"翻到尽头"的唯一可靠信号
		if (items.length === 0) {
			break;
		}

		let hitKnown = false;

		for (const raw of items) {
			const id = readSubmitId(raw);

			// 增量终止条件：首条 id <= 本地 max 即停。
			// 不以"页数用完"或"空数组"为主终止条件——`from` 是偏移量，
			// 期间有新提交会整体后移，会造成重复与漏读交错。
			if (cursor > 0 && id <= cursor) {
				reachedKnown = true;
				hitKnown = true;
				break;
			}

			const parsed = parseStatusItem(raw, id);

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

		if (hitKnown) {
			break;
		}

		if (items.length < CODEFORCES_PAGE_SIZE) {
			break;
		}

		offset += CODEFORCES_PAGE_SIZE;
	}

	return { submissions, pendingSkipped, reachedKnown, pages };
}

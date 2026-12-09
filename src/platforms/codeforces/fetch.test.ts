import { describe, expect, it, vi } from "vitest";
import type { Submission } from "../../domain/submission";
import { EMPTY_SUBMISSION_METRICS } from "../../domain/submission";
import { isPlatformFetchError } from "../fetch-types";
import { CODEFORCES_PAGE_SIZE } from "./contract";
import { codeforcesCursor, fetchCodeforcesSubmissions } from "./fetch";

function jsonResponse(body: unknown, status = 200): Response {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: async () => body,
	} as unknown as Response;
}

/** 按请求顺序返回预设响应，同时记录每次请求的 URL */
function mockFetch(responses: Response[]) {
	const calls: string[] = [];
	const impl = vi.fn(async (input: RequestInfo | URL) => {
		const url = String(input);
		calls.push(url);
		const next = responses[Math.min(calls.length - 1, responses.length - 1)];
		return next;
	});

	return { impl: impl as unknown as typeof fetch, calls };
}

type RawOptions = {
	id: number;
	verdict?: string | null;
	contestId?: number | null;
	index?: string;
	name?: string;
	rating?: number | null;
	points?: number | null;
	creationTimeSeconds?: number;
	/** 缺省给一组标签；传 null 表示响应里没有 tags 字段 */
	tags?: string[] | null;
};

function rawStatus(options: RawOptions): Record<string, unknown> {
	const contestId = options.contestId === undefined ? 100 : options.contestId;
	const raw: Record<string, unknown> = {
		id: options.id,
		creationTimeSeconds: options.creationTimeSeconds ?? 1_700_000_000,
		problem: {
			...(contestId === null ? { problemsetName: "acmsguru" } : { contestId }),
			index: options.index ?? "A",
			name: options.name ?? "Example",
			type: "PROGRAMMING",
			...(options.rating === undefined || options.rating === null
				? {}
				: { rating: options.rating }),
			...(options.tags === null ? {} : { tags: options.tags ?? ["greedy", "math"] }),
		},
		author: { members: [{ handle: "tourist" }], participantType: "PRACTICE" },
		programmingLanguage: "C++23",
	};

	if (contestId !== null) {
		raw.contestId = contestId;
	}

	if (options.verdict !== null) {
		raw.verdict = options.verdict ?? "OK";
	}

	if (options.points !== undefined && options.points !== null) {
		raw.points = options.points;
	}

	return raw;
}

function knownSubmission(submitId: number): Submission {
	return {
		platform: "Codeforces",
		submitId,
		submitTime: new Date(1_600_000_000_000),
		submitStatus: "AC",
		submitScore: null,
		submitContest: null,
		problem: { platform: "Codeforces", id: "1A", name: "Theatre Square", difficulty: 800, tags: [] },
		metrics: EMPTY_SUBMISSION_METRICS,
	};
}

const noThrottle = { minIntervalMs: 0 } as const;

describe("fetchCodeforcesSubmissions", () => {
	it("maps verdicts, scores and problem identity", async () => {
		const mock = mockFetch([
			jsonResponse({
				status: "OK",
				result: [
					rawStatus({ id: 30, verdict: "OK", contestId: 100, index: "E", rating: 2400 }),
					rawStatus({ id: 29, verdict: "PRESENTATION_ERROR" }),
					rawStatus({ id: 28, verdict: "SKIPPED" }),
					rawStatus({ id: 27, verdict: "PARTIAL", points: 40 }),
					rawStatus({ id: 26, verdict: "PARTIAL", points: 0 }),
					rawStatus({ id: 25, verdict: "PARTIAL" }),
					rawStatus({ id: 24, verdict: "SOMETHING_NEW" }),
					rawStatus({ id: 23, verdict: "COMPILATION_ERROR" }),
				],
			}),
		]);

		const result = await fetchCodeforcesSubmissions("tourist", {
			...noThrottle,
			fetchImpl: mock.impl,
		});

		expect(result.submissions.map((s) => [s.submitId, s.submitStatus])).toEqual([
			[30, "AC"],
			[29, "WA"],
			[28, "NAC"],
			// PARTIAL 依赖分数：正分落部分分，0 分等价 WA，缺分数无法判定
			[27, "NAC"],
			[26, "WA"],
			[25, "UKE"],
			// 表外取值必须兜底而不是抛错——官方文档枚举已被实测证伪
			[24, "UKE"],
			[23, "CE"],
		]);

		const first = result.submissions[0];
		expect(first.problem).toEqual({
			platform: "Codeforces",
			id: "100E",
			name: "Example",
			difficulty: 2400,
			tags: ["greedy", "math"],
		});
		expect(first.submitTime.getTime()).toBe(1_700_000_000_000);
		expect(first.submitContest).toEqual({ contestId: 100, participantType: "PRACTICE" });
		expect(result.submissions[3].submitScore).toBe(40);
		expect(result.pages).toBe(1);
	});

	it("标签缺失或含非字符串项时归一化，不影响记录解析", async () => {
		const mock = mockFetch([
			jsonResponse({
				status: "OK",
				result: [
					rawStatus({ id: 20, verdict: "OK", tags: null }),
					rawStatus({ id: 19, verdict: "OK", tags: ["dp", 42, "", "dp"] as unknown as string[] }),
				],
			}),
		]);

		const result = await fetchCodeforcesSubmissions("tourist", {
			...noThrottle,
			fetchImpl: mock.impl,
		});

		// 字段缺失 → 空数组；非字符串与空串被剔除
		expect(result.submissions[0].problem.tags).toEqual([]);
		expect(result.submissions[1].problem.tags).toEqual(["dp", "dp"]);
	});

	it("splits gym submissions by contestId, not by problem type", async () => {
		const mock = mockFetch([
			jsonResponse({
				status: "OK",
				result: [
					rawStatus({ id: 2, contestId: 103_104 }),
					rawStatus({ id: 1, contestId: 2279 }),
				],
			}),
		]);

		const result = await fetchCodeforcesSubmissions("tourist", {
			...noThrottle,
			fetchImpl: mock.impl,
		});

		expect(result.submissions.map((s) => s.platform)).toEqual(["CFGym", "Codeforces"]);
		expect(result.submissions[0].problem.platform).toBe("CFGym");
		expect(result.submissions[0].problem.id).toBe("103104A");
	});

	it("skips non-terminal verdicts so the cursor never passes them", async () => {
		const mock = mockFetch([
			jsonResponse({
				status: "OK",
				result: [
					rawStatus({ id: 10, verdict: "TESTING" }),
					rawStatus({ id: 9, verdict: "SUBMITTED" }),
					// verdict 缺失：文档标注 "Can be absent"，同样视为未判定
					rawStatus({ id: 8, verdict: null }),
					rawStatus({ id: 7, verdict: "OK" }),
				],
			}),
		]);

		const result = await fetchCodeforcesSubmissions("tourist", {
			...noThrottle,
			fetchImpl: mock.impl,
		});

		expect(result.submissions.map((s) => s.submitId)).toEqual([7]);
		expect(result.pendingSkipped).toBe(3);
	});

	it("stops at the first record not newer than the local cursor", async () => {
		const mock = mockFetch([
			jsonResponse({
				status: "OK",
				// 满页，但第 3 条已落在本地已知区间内
				result: [
					rawStatus({ id: 300 }),
					rawStatus({ id: 200 }),
					rawStatus({ id: 100 }),
					rawStatus({ id: 99 }),
				],
			}),
		]);

		const result = await fetchCodeforcesSubmissions("tourist", {
			...noThrottle,
			fetchImpl: mock.impl,
			known: [knownSubmission(100)],
			onProgress: () => undefined,
		});

		expect(result.submissions.map((s) => s.submitId)).toEqual([300, 200]);
		expect(result.reachedKnown).toBe(true);
		expect(mock.calls).toHaveLength(1);
		expect(mock.calls[0]).toContain("from=1");
	});

	it("advances the 1-based offset and stops on a short page", async () => {
		const fullPage = Array.from({ length: CODEFORCES_PAGE_SIZE }, (_, index) =>
			rawStatus({ id: 5000 - index }),
		);

		const mock = mockFetch([
			jsonResponse({ status: "OK", result: fullPage }),
			jsonResponse({ status: "OK", result: [] }),
		]);

		const result = await fetchCodeforcesSubmissions("tourist", {
			...noThrottle,
			fetchImpl: mock.impl,
		});

		expect(result.submissions).toHaveLength(CODEFORCES_PAGE_SIZE);
		expect(result.reachedKnown).toBe(false);
		expect(result.pages).toBe(2);
		expect(mock.calls[0]).toContain("from=1");
		expect(mock.calls[1]).toContain(`from=${String(CODEFORCES_PAGE_SIZE + 1)}`);
	});

	it("reports Call limit exceeded as a retryable rate limit", async () => {
		const mock = mockFetch([
			jsonResponse({ status: "FAILED", comment: "Call limit exceeded" }),
		]);

		let caught: unknown;

		try {
			await fetchCodeforcesSubmissions("tourist", {
				...noThrottle,
				fetchImpl: mock.impl,
			});
		} catch (error) {
			caught = error;
		}

		expect(isPlatformFetchError(caught)).toBe(true);

		if (!isPlatformFetchError(caught)) {
			throw new Error("expected a PlatformFetchError");
		}

		expect(caught.reason).toBe("rate-limited");
	});

	it("reads the failure envelope even when the status code is 400", async () => {
		const mock = mockFetch([
			jsonResponse({ status: "FAILED", comment: "handle: User with handle zzz not found" }, 400),
		]);

		let caught: unknown;

		try {
			await fetchCodeforcesSubmissions("zzz", {
				...noThrottle,
				fetchImpl: mock.impl,
			});
		} catch (error) {
			caught = error;
		}

		if (!isPlatformFetchError(caught)) {
			throw new Error("expected a PlatformFetchError");
		}

		expect(caught.reason).toBe("not-found");
	});
});

describe("codeforcesCursor", () => {
	it("returns the largest known submitId and 0 when empty", () => {
		expect(codeforcesCursor([])).toBe(0);
		expect(codeforcesCursor([knownSubmission(5), knownSubmission(42), knownSubmission(7)])).toBe(42);
	});
});

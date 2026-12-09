import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Submission } from "../../domain/submission";
import { EMPTY_SUBMISSION_METRICS } from "../../domain/submission";
import { isPlatformFetchError } from "../fetch-types";
import {
	ATCODER_PROBLEM_MODELS_RESOURCE,
	ATCODER_PROBLEMS_RESOURCE,
	ATCODER_SUBMISSIONS_PAGE_LIMIT,
} from "./contract";
import { atCoderCursor, fetchAtCoderSubmissions } from "./fetch";
import { resetAtCoderProblemMetadataCache } from "./metadata";

function jsonResponse(body: unknown, status = 200): Response {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: async () => body,
	} as unknown as Response;
}

type Route = {
	match: string;
	/** 依次消费；用尽后重复最后一个 */
	bodies: unknown[];
	status?: number;
};

function mockFetch(routes: Route[]) {
	const calls: string[] = [];
	const used = new Map<string, number>();

	const impl = vi.fn(async (input: RequestInfo | URL) => {
		const url = String(input);
		calls.push(url);

		const route = routes.find((candidate) => url.includes(candidate.match));

		if (route === undefined) {
			throw new Error(`unexpected request: ${url}`);
		}

		const index = used.get(route.match) ?? 0;
		used.set(route.match, index + 1);

		const body = route.bodies[Math.min(index, route.bodies.length - 1)];

		return jsonResponse(body, route.status ?? 200);
	});

	return { impl: impl as unknown as typeof fetch, calls };
}

type RawOptions = {
	id: number;
	epochSecond?: number;
	result?: string;
	point?: number | null;
	problemId?: string;
	contestId?: string | null;
};

function rawSubmission(options: RawOptions): Record<string, unknown> {
	return {
		id: options.id,
		epoch_second: options.epochSecond ?? 1_700_000_000 + options.id,
		problem_id: options.problemId ?? "abc300_a",
		contest_id: options.contestId === undefined ? "abc300" : options.contestId,
		user_id: "tourist",
		language: "C++ 20 (gcc 12.2)",
		point: options.point === undefined ? 100 : options.point,
		length: 512,
		result: options.result ?? "AC",
		execution_time: 30,
	};
}

function knownSubmission(submitId: number, epochSecond: number): Submission {
	return {
		platform: "AtCoder",
		submitId,
		submitTime: new Date(epochSecond * 1000),
		submitStatus: "AC",
		submitScore: 100,
		submitContest: { contestId: "abc300" },
		problem: { platform: "AtCoder", id: "abc300_a", name: "abc300_a", difficulty: null, tags: [] },
		metrics: EMPTY_SUBMISSION_METRICS,
	};
}

const fast = { minIntervalMs: 0, withProblemMetadata: false } as const;

describe("fetchAtCoderSubmissions", () => {
	beforeEach(() => {
		resetAtCoderProblemMetadataCache();
	});

	it("maps result enum, score and problem identity", async () => {
		const mock = mockFetch([
			{
				match: "/user/submissions",
				bodies: [[
					rawSubmission({ id: 5, result: "AC", point: 400 }),
					rawSubmission({ id: 4, result: "QLE" }),
					rawSubmission({ id: 3, result: "CE", point: 0 }),
					rawSubmission({ id: 2, result: "IE" }),
					rawSubmission({ id: 1, result: "SOMETHING_NEW" }),
				]],
			},
		]);

		const result = await fetchAtCoderSubmissions("tourist", { ...fast, fetchImpl: mock.impl });

		expect(result.submissions.map((s) => [s.submitId, s.submitStatus, s.submitScore])).toEqual([
			[5, "AC", 400],
			// QLE（输出超限）与 OLE 归入同一桶
			[4, "OLE", 100],
			// CE 的 point 是 0.0，是"零分"而不是"未知"
			[3, "CE", 0],
			[2, "UKE", 100],
			[1, "UKE", 100],
		]);

		expect(result.submissions[0].problem).toEqual({
			platform: "AtCoder",
			id: "abc300_a",
			name: "abc300_a",
			difficulty: null,
			tags: [],
		});
		expect(result.submissions[0].submitContest).toEqual({ contestId: "abc300" });
		expect(result.pages).toBe(1);
	});

	it("skips pending judgements so the cursor never passes them", async () => {
		const mock = mockFetch([
			{
				match: "/user/submissions",
				bodies: [[
					rawSubmission({ id: 3, result: "WJ" }),
					rawSubmission({ id: 2, result: "Judging" }),
					rawSubmission({ id: 1, result: "AC" }),
				]],
			},
		]);

		const result = await fetchAtCoderSubmissions("tourist", { ...fast, fetchImpl: mock.impl });

		expect(result.submissions.map((s) => s.submitId)).toEqual([1]);
		expect(result.pendingSkipped).toBe(2);
	});

	it("re-reads the inclusive boundary second and dedupes by id", async () => {
		const mock = mockFetch([
			{
				match: "/user/submissions",
				bodies: [[
					// from_second=100 含边界 → 本地已有的 50 会再次出现
					rawSubmission({ id: 50, epochSecond: 100 }),
					rawSubmission({ id: 51, epochSecond: 100 }),
					rawSubmission({ id: 52, epochSecond: 120 }),
				]],
			},
		]);

		const result = await fetchAtCoderSubmissions("tourist", {
			...fast,
			fetchImpl: mock.impl,
			known: [knownSubmission(50, 100)],
		});

		expect(mock.calls[0]).toContain("from_second=100");
		expect(result.submissions.map((s) => s.submitId)).toEqual([51, 52]);
		expect(result.reachedKnown).toBe(true);
	});

	it("advances the cursor by the last second of a full page", async () => {
		const fullPage = Array.from(
			{ length: ATCODER_SUBMISSIONS_PAGE_LIMIT },
			(_, index) => rawSubmission({ id: index + 1, epochSecond: index + 1 }),
		);

		const mock = mockFetch([
			{
				match: "/user/submissions",
				bodies: [fullPage, [rawSubmission({ id: 501, epochSecond: 501 })]],
			},
		]);

		const result = await fetchAtCoderSubmissions("tourist", { ...fast, fetchImpl: mock.impl });

		expect(result.submissions).toHaveLength(501);
		expect(result.pages).toBe(2);
		expect(mock.calls[0]).toContain("from_second=0");
		expect(mock.calls[1]).toContain(`from_second=${String(ATCODER_SUBMISSIONS_PAGE_LIMIT)}`);
		// 首次全量抓取没有碰到本地记录
		expect(result.reachedKnown).toBe(false);
	});

	it("enriches problem names and difficulty from kenkoooo resources", async () => {
		const mock = mockFetch([
			{
				match: "/user/submissions",
				bodies: [[rawSubmission({ id: 1, problemId: "arc168_b" })]],
			},
			{
				match: "problems.json",
				bodies: [[{ id: "arc168_b", contest_id: "arc168", problem_index: "B", name: "Subsegments", title: "B - Subsegments" }]],
			},
			{
				match: "problem-models.json",
				bodies: [{ arc168_b: { slope: 1, intercept: 2, difficulty: 1234, is_experimental: false } }],
			},
		]);

		const result = await fetchAtCoderSubmissions("tourist", {
			minIntervalMs: 0,
			fetchImpl: mock.impl,
		});

		expect(result.submissions[0].problem).toEqual({
			platform: "AtCoder",
			id: "arc168_b",
			name: "Subsegments",
			difficulty: 1234,
			tags: [],
		});
		expect(mock.calls.some((url) => url.startsWith(ATCODER_PROBLEMS_RESOURCE))).toBe(true);
		expect(mock.calls.some((url) => url.startsWith(ATCODER_PROBLEM_MODELS_RESOURCE))).toBe(true);
	});

	it("degrades to the problem id when the metadata resources are unavailable", async () => {
		const mock = mockFetch([
			{
				match: "/user/submissions",
				bodies: [[rawSubmission({ id: 1, problemId: "arc168_b" })]],
			},
			{ match: "problems.json", bodies: [{ error: "not found" }], status: 503 },
			{ match: "problem-models.json", bodies: [{ error: "not found" }], status: 503 },
		]);

		const result = await fetchAtCoderSubmissions("tourist", {
			minIntervalMs: 0,
			fetchImpl: mock.impl,
		});

		// 题名是增强项而非契约项：资源不可用不应阻断抓取
		expect(result.submissions).toHaveLength(1);
		expect(result.submissions[0].problem.name).toBe("arc168_b");
		expect(result.submissions[0].problem.difficulty).toBeNull();
	});

	it("reports 404 as not-found", async () => {
		const mock = mockFetch([
			{ match: "/user/submissions", bodies: [{ error: "not found" }], status: 404 },
		]);

		let caught: unknown;

		try {
			await fetchAtCoderSubmissions("nobody", { ...fast, fetchImpl: mock.impl });
		} catch (error) {
			caught = error;
		}

		if (!isPlatformFetchError(caught)) {
			throw new Error("expected a PlatformFetchError");
		}

		expect(caught.reason).toBe("not-found");
	});
});

describe("atCoderCursor", () => {
	it("returns the largest epoch second and 0 when empty", () => {
		expect(atCoderCursor([])).toBe(0);
		expect(atCoderCursor([knownSubmission(1, 100), knownSubmission(2, 300)])).toBe(300);
	});
});

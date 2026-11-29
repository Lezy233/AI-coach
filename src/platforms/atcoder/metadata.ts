import { isObject, readNumber, readString } from "../guards";
import { requestJson } from "../http";
import {
	ATCODER_PROBLEM_MODELS_RESOURCE,
	ATCODER_PROBLEMS_RESOURCE,
} from "./contract";

/**
 * AtCoder 题名与难度的补全。
 *
 * kenkoooo 的提交记录只给 `problem_id`（如 `arc168_b`），不含题名；
 * 而分析提示词会直接序列化整个 `Submission`，题名缺失会明显降低建议质量。
 * 因此从 `resources/*.json` 补两项：
 * - `problems.json`（约 1.3MB，10034 条）→ `name`
 * - `problem-models.json`（约 1.2MB，以 problem_id 为键的字典）→ `difficulty`（IRT 估计值，可为负、可缺失）
 *
 * 代价与策略：两份资源共约 2.4MB，只在**本次确实拉到新提交**时才下载，
 * 并在本会话内缓存一次。两者都失败时整体降级为 `null`，调用方回退到题目 id，
 * 不阻断抓取——题名是增强项，不是契约项。
 */

export type AtCoderProblemMetadata = {
	name: string;
	/** IRT 估计难度，可为负数；缺失为 null */
	difficulty: number | null;
};

export type AtCoderProblemMetadataOptions = {
	fetchImpl?: typeof fetch;
	signal?: AbortSignal;
};

type MetadataMap = ReadonlyMap<string, AtCoderProblemMetadata>;

let cache: MetadataMap | null = null;
let inflight: Promise<MetadataMap | null> | null = null;

function readDifficulties(payload: unknown): Map<string, number> {
	const difficulties = new Map<string, number>();

	if (!isObject(payload)) {
		return difficulties;
	}

	for (const [problemId, entry] of Object.entries(payload)) {
		if (!isObject(entry)) {
			continue;
		}

		const difficulty = readNumber(entry, "difficulty");

		if (difficulty !== null) {
			difficulties.set(problemId, difficulty);
		}
	}

	return difficulties;
}

async function build(
	options: AtCoderProblemMetadataOptions,
): Promise<MetadataMap | null> {
	const [problems, models] = await Promise.all([
		requestJson(ATCODER_PROBLEMS_RESOURCE, {
			label: "AtCoder 题目资源",
			fetchImpl: options.fetchImpl,
			signal: options.signal,
		}),
		requestJson(ATCODER_PROBLEM_MODELS_RESOURCE, {
			label: "AtCoder 难度资源",
			fetchImpl: options.fetchImpl,
			signal: options.signal,
		}),
	]);

	if (problems.kind === "failure" || !Array.isArray(problems.payload)) {
		return null;
	}

	const difficulties =
		models.kind === "response" ? readDifficulties(models.payload) : new Map<string, number>();

	const metadata = new Map<string, AtCoderProblemMetadata>();

	for (const raw of problems.payload) {
		if (!isObject(raw)) {
			continue;
		}

		const id = readString(raw, "id");
		const name = readString(raw, "name");

		if (id === null || name === null) {
			continue;
		}

		metadata.set(id, { name, difficulty: difficulties.get(id) ?? null });
	}

	return metadata;
}

/**
 * 取得题名/难度表；本会话内只下载一次。
 * 任何失败都归一为 `null`（调用方回退到题目 id），不抛错。
 */
export function loadAtCoderProblemMetadata(
	options: AtCoderProblemMetadataOptions = {},
): Promise<MetadataMap | null> {
	if (cache !== null) {
		return Promise.resolve(cache);
	}

	if (inflight !== null) {
		return inflight;
	}

	inflight = build(options)
		.then((metadata) => {
			cache = metadata;
			inflight = null;

			return metadata;
		})
		.catch(() => {
			inflight = null;

			return null;
		});

	return inflight;
}

/** 仅供测试：清空会话级缓存 */
export function resetAtCoderProblemMetadataCache(): void {
	cache = null;
	inflight = null;
}

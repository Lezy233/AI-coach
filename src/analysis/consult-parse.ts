import type {
	ConsultCandidate,
	ConsultGap,
	ConsultKbRef,
	ConsultProblemRef,
	ConsultRejection,
	ConsultResult,
} from '../domain/consult';
import { isPlatform, type Platform } from '../domain/platform';
import { problemKey } from '../domain/problem';
import { extractJson } from './parse';

/**
 * 咨询结果解析：结构校验 + 事实性白名单校验。
 *
 * 两类问题分开处理，这是本模块的核心约定：
 * - **结构不合法**（不是对象、platform 不是合法平台、id 缺失）→ 抛错，整次咨询失败。
 *   这类错误说明模型没按 schema 输出，其余字段同样不可信，重试或改 prompt 才有意义。
 * - **事实性幻觉**（题号不在候选集、引用了不存在的知识库条目）→ 剔除该条并记入
 *   `rejected`，其余内容照常返回。回复正文往往仍然有用，为了一个编造的题号丢掉整篇
 *   回复得不偿失；而剔除记录本身又是「知识库缺口」与「幻觉率」的可观测信号。
 *
 * 题目名、难度与来源**一律由本地候选集回填**，模型在这三项上的输出被直接忽略——
 * prompt 里本来就没注入它们，模型只能编。
 */

type UnknownRecord = Record<string, unknown>;

export type ConsultParseOptions = {
	/** 本次允许推荐的题目：`Platform/id` → 候选 */
	candidates: ReadonlyMap<string, ConsultCandidate>;
	/** 本次允许引用的知识库条目：id → 类型 */
	kbIds: ReadonlyMap<string, 'tip' | 'pack'>;
};

export type ParsedConsult = {
	result: ConsultResult;
	rejected: ConsultRejection[];
};

function isObject(value: unknown): value is UnknownRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(path: string): Error {
	return new Error(`咨询结果中的 ${path} 字段不符合预期`);
}

function readText(
	input: UnknownRecord,
	key: string,
	path: string,
	allowEmpty = false,
): string {
	const value = input[key];

	if (typeof value !== 'string' || (!allowEmpty && value.length === 0)) {
		throw invalid(path);
	}

	return value;
}

/** 缺失或 null 都视为「没给」，交给调用方决定默认值 */
function readOptionalText(
	input: UnknownRecord,
	key: string,
	path: string,
): string | null {
	const value = input[key];

	if (value === undefined || value === null) {
		return null;
	}

	if (typeof value !== 'string') {
		throw invalid(path);
	}

	return value;
}

function readOptionalDifficulty(
	input: UnknownRecord,
	key: string,
	path: string,
): number | null {
	const value = input[key];

	if (value === undefined || value === null) {
		return null;
	}

	if (typeof value !== 'number' || !Number.isFinite(value)) {
		throw invalid(path);
	}

	return value;
}

/** 候选键与 `domain/problem.ts` 的 `problemKey` 是同一个函数：体检与咨询共用一套口径 */
export function consultProblemKey(problem: { platform: Platform; id: string }): string {
	return problemKey(problem);
}

function parseProblemRef(input: unknown, path: string): ConsultProblemRef {
	if (!isObject(input)) {
		throw invalid(path);
	}

	if (!isPlatform(input.platform)) {
		throw invalid(`${path}.platform`);
	}

	const id = readText(input, 'id', `${path}.id`);

	return {
		platform: input.platform,
		id,
		// 下面三项只是「结构占位」：语义层会用候选集覆盖，备份等宽松路径才可能保留
		name: readOptionalText(input, 'name', `${path}.name`),
		difficulty: readOptionalDifficulty(input, 'difficulty', `${path}.difficulty`),
		source: readOptionalText(input, 'source', `${path}.source`),
		reason: readOptionalText(input, 'reason', `${path}.reason`) ?? '',
	};
}

function parseKbRefInput(input: unknown, path: string): { id: string; note: string } {
	if (!isObject(input)) {
		throw invalid(path);
	}

	return {
		id: readText(input, 'id', `${path}.id`),
		note: readOptionalText(input, 'note', `${path}.note`) ?? '',
	};
}

function parseGap(input: unknown, path: string): ConsultGap {
	if (!isObject(input)) {
		throw invalid(path);
	}

	return {
		topic: readText(input, 'topic', `${path}.topic`),
		reason: readOptionalText(input, 'reason', `${path}.reason`) ?? '',
	};
}

function readOptionalArray(input: UnknownRecord, key: string, path: string): unknown[] {
	const value = input[key];

	if (value === undefined || value === null) {
		return [];
	}

	if (!Array.isArray(value)) {
		throw invalid(path);
	}

	return value;
}

function readRequiredArray(input: UnknownRecord, key: string, path: string): unknown[] {
	const value = input[key];

	if (!Array.isArray(value)) {
		throw invalid(path);
	}

	return value;
}

/** 落库形态的引用：kind 由本地判定后已经写进记录，恢复时必须仍是合法值 */
function parseKbRefRecord(input: unknown, path: string): ConsultKbRef {
	if (!isObject(input)) {
		throw invalid(path);
	}

	const kind = input.kind;

	if (kind !== 'tip' && kind !== 'pack') {
		throw invalid(`${path}.kind`);
	}

	return {
		id: readText(input, 'id', `${path}.id`),
		kind,
		note: readOptionalText(input, 'note', `${path}.note`) ?? '',
	};
}

/**
 * 只做结构校验的咨询结果解析，**不做白名单校验**。
 *
 * 用于恢复已落库的记录（备份包导入）：那时候选集与知识库版本都已不可考，
 * 再校验一遍只会把合法记录误判成幻觉。因此与 `parseConsultResult` 的区别是
 * 宽容方向相反——模型输出允许省略 `problems` / `kbRefs` / `gaps`，
 * 而落库记录必须三个数组都在，且 `kbRefs.kind` 必须是本地写下的合法值。
 */
export function parseConsultResultStructure(input: unknown): ConsultResult {
	if (!isObject(input)) {
		throw new Error('咨询结果必须是对象');
	}

	return {
		reply: readText(input, 'reply', 'reply'),
		problems: readRequiredArray(input, 'problems', 'problems').map((item, index) =>
			parseProblemRef(item, `problems[${index}]`),
		),
		kbRefs: readRequiredArray(input, 'kbRefs', 'kbRefs').map((item, index) =>
			parseKbRefRecord(item, `kbRefs[${index}]`),
		),
		gaps: readRequiredArray(input, 'gaps', 'gaps').map((item, index) =>
			parseGap(item, `gaps[${index}]`),
		),
	};
}

/**
 * 解析模型返回的咨询结果。
 *
 * `candidates` 与 `kbIds` 由 `buildConsultMessages` 一并给出：解析用的白名单必须与
 * 本次 prompt 注入的内容**同源**，否则要么把合法推荐误判成幻觉，要么放过编造。
 */
export function parseConsultResult(
	input: unknown,
	options: ConsultParseOptions,
): ParsedConsult {
	if (!isObject(input)) {
		throw new Error('咨询结果必须是对象');
	}

	const reply = readText(input, 'reply', 'reply');
	const problems: ConsultProblemRef[] = [];
	const kbRefs: ConsultKbRef[] = [];
	const rejected: ConsultRejection[] = [];
	const seenProblems = new Set<string>();
	const seenKbRefs = new Set<string>();

	readOptionalArray(input, 'problems', 'problems').forEach((item, index) => {
		const reference = parseProblemRef(item, `problems[${index}]`);
		const key = consultProblemKey(reference);

		if (seenProblems.has(key)) {
			return;
		}

		const candidate = options.candidates.get(key);

		if (candidate === undefined) {
			rejected.push({
				kind: 'problem',
				key,
				reason: '不在本次注入的候选题目内',
			});
			return;
		}

		seenProblems.add(key);
		problems.push({
			platform: reference.platform,
			id: reference.id,
			// 候选集里的题目一定带 name 与 difficulty（知识库题单与本地题单都有），
			// 但 difficulty 本身允许为 null（平台没有难度数据）
			name: candidate.problem.name,
			difficulty: candidate.problem.difficulty,
			source: candidate.source,
			reason: reference.reason,
		});
	});

	readOptionalArray(input, 'kbRefs', 'kbRefs').forEach((item, index) => {
		const reference = parseKbRefInput(item, `kbRefs[${index}]`);

		if (seenKbRefs.has(reference.id)) {
			return;
		}

		const kind = options.kbIds.get(reference.id);

		if (kind === undefined) {
			rejected.push({
				kind: 'kbRef',
				key: reference.id,
				reason: '不是本次注入的知识库条目 id',
			});
			return;
		}

		seenKbRefs.add(reference.id);
		kbRefs.push({ id: reference.id, kind, note: reference.note });
	});

	const gaps = readOptionalArray(input, 'gaps', 'gaps').map((item, index) =>
		parseGap(item, `gaps[${index}]`),
	);

	return { result: { reply, problems, kbRefs, gaps }, rejected };
}

export function parseConsultResultJson(
	text: string,
	options: ConsultParseOptions,
): ParsedConsult {
	let input: unknown;

	try {
		input = JSON.parse(extractJson(text));
	} catch {
		throw new Error('咨询结果不是有效的 JSON');
	}

	return parseConsultResult(input, options);
}

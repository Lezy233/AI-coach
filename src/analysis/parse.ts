import {
	isCatalog,
	type AnalysisCandidate,
	type AnalysisProblemRef,
	type AnalysisRejection,
	type AnalysisResult,
	type FollowUp,
	type Suggestion,
} from '../domain/analysis';
import { isPlatform } from '../domain/platform';
import { problemKey } from '../domain/problem';

type UnknownRecord = Record<string, unknown>;

const FOLLOW_UP_STATUSES: ReadonlySet<FollowUp['status']> = new Set([
	'not-done',
	'in-progress',
	'done',
]);

export type AnalysisParseOptions = {
	/** 本次允许引用的题目：`Platform/id` → 候选 */
	candidates: ReadonlyMap<string, AnalysisCandidate>;
};

export type ParsedAnalysis = {
	result: AnalysisResult;
	rejected: AnalysisRejection[];
};

function isObject(value: unknown): value is UnknownRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

function isFollowUpStatus(value: unknown): value is FollowUp['status'] {
	return typeof value === 'string' &&
		FOLLOW_UP_STATUSES.has(value as FollowUp['status']);
}

function invalid(path: string): Error {
	return new Error(`分析结果中的 ${path} 字段不符合预期`);
}

function readString(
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

/** 缺失或 null 都视为「没给」，交给调用方决定默认值 */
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

function parseFollowUp(input: unknown, index: number): FollowUp {
	const path = `followUp[${index}]`;

	if (!isObject(input)) {
		throw invalid(path);
	}

	const suggestionRef = readString(input, 'suggestionRef', `${path}.suggestionRef`);
	const status = input.status;

	if (!isFollowUpStatus(status)) {
		throw invalid(`${path}.status`);
	}

	return {
		suggestionRef,
		status,
		comments: readString(input, 'comments', `${path}.comments`, true),
	};
}

/**
 * 模型输出的题目引用：只有 `platform` / `id` / `reason` 三项可信。
 *
 * 模型即使多写了 `name` / `difficulty` / `source` 也会被忽略——prompt 里没有注入
 * 逐题题目名与难度，它在这两项上只能编。
 */
function parseProblemRefInput(
	input: unknown,
	path: string,
): { platform: AnalysisProblemRef['platform']; id: string; reason: string } {
	if (!isObject(input)) {
		throw invalid(path);
	}

	if (!isPlatform(input.platform)) {
		throw invalid(`${path}.platform`);
	}

	return {
		platform: input.platform,
		id: readString(input, 'id', `${path}.id`),
		reason: readOptionalText(input, 'reason', `${path}.reason`) ?? '',
	};
}

/** 落库形态的题目引用：name / difficulty / source 是本地写下的，恢复时必须仍是合法值 */
function parseProblemRefRecord(input: unknown, path: string): AnalysisProblemRef {
	if (!isObject(input)) {
		throw invalid(path);
	}

	if (
		!isPlatform(input.platform) ||
		typeof input.id !== 'string' || input.id.length === 0 ||
		typeof input.name !== 'string' || input.name.length === 0 ||
		!(input.difficulty === null || isFiniteNumber(input.difficulty))
	) {
		throw invalid(path);
	}

	return {
		platform: input.platform,
		id: input.id,
		name: input.name,
		difficulty: input.difficulty,
		source: readString(input, 'source', `${path}.source`),
		reason: readOptionalText(input, 'reason', `${path}.reason`) ?? '',
	};
}

/**
 * 一条建议里的题目引用：命中候选集才保留，并回填题目名、难度与来源。
 *
 * 不在候选集内的整条剔除并记入 `rejected`，**不影响其余内容**——体检的总结与
 * 建议正文往往仍然可用，为了一个编造的题号丢掉整次分析得不偿失。
 */
function resolveRelatedProblems(
	input: UnknownRecord,
	path: string,
	options: AnalysisParseOptions,
	rejected: AnalysisRejection[],
): AnalysisProblemRef[] {
	const resolved: AnalysisProblemRef[] = [];
	const seen = new Set<string>();

	readOptionalArray(input, 'relatedProblems', `${path}.relatedProblems`)
		.forEach((item, index) => {
			const reference = parseProblemRefInput(item, `${path}.relatedProblems[${index}]`);
			const key = problemKey(reference);

			if (seen.has(key)) {
				return;
			}

			const candidate = options.candidates.get(key);

			if (candidate === undefined) {
				rejected.push({ key, reason: '不在本次注入的候选题目内' });
				return;
			}

			seen.add(key);
			resolved.push({
				platform: reference.platform,
				id: reference.id,
				name: candidate.problem.name,
				difficulty: candidate.problem.difficulty,
				source: candidate.source,
				reason: reference.reason,
			});
		});

	return resolved;
}

function parseSuggestionInput(
	input: unknown,
	index: number,
	options: AnalysisParseOptions,
	rejected: AnalysisRejection[],
): Suggestion {
	const path = `suggestions[${index}]`;

	if (!isObject(input)) {
		throw invalid(path);
	}

	const suggestion: Suggestion = {
		category: isCatalog(input.category) ? input.category : 'other',
		title: readString(input, 'title', `${path}.title`),
		relatedProblems: resolveRelatedProblems(input, path, options, rejected),
		basis: readString(input, 'basis', `${path}.basis`),
	};

	const detail = readOptionalText(input, 'detail', `${path}.detail`);

	if (detail !== null) {
		suggestion.detail = detail;
	}

	return suggestion;
}

function parseSuggestionRecord(input: unknown, index: number): Suggestion {
	const path = `suggestions[${index}]`;

	if (!isObject(input)) {
		throw invalid(path);
	}

	const suggestion: Suggestion = {
		category: isCatalog(input.category) ? input.category : 'other',
		title: readString(input, 'title', `${path}.title`),
		relatedProblems: readOptionalArray(input, 'relatedProblems', `${path}.relatedProblems`)
			.map((item, itemIndex) =>
				parseProblemRefRecord(item, `${path}.relatedProblems[${itemIndex}]`),
			),
		basis: readString(input, 'basis', `${path}.basis`),
	};

	const detail = readOptionalText(input, 'detail', `${path}.detail`);

	if (detail !== null) {
		suggestion.detail = detail;
	}

	return suggestion;
}

/**
 * 解析模型返回的体检结果：结构校验 + 题目白名单校验。
 *
 * 两类问题分开处理：
 * - **结构不合法**（不是对象、platform 不是合法平台、title / basis 缺失）→ 抛错，
 *   整次分析失败。这类错误说明模型没按 schema 输出，其余字段同样不可信。
 * - **编造题号**（不在本次候选集内）→ 只剔除该条并记入 `rejected`，其余照常返回。
 *
 * `candidates` 必须与本次 prompt 注入**同源**（由 `buildAnalysisMessages` 一并给出），
 * 否则要么把合法引用误判成幻觉，要么放过编造。
 */
export function parseAnalysisResult(
	input: unknown,
	options: AnalysisParseOptions,
): ParsedAnalysis {
	if (!isObject(input)) {
		throw new Error('分析结果必须是对象');
	}

	const summary = readString(input, 'summary', 'summary');

	if (!Array.isArray(input.suggestions)) {
		throw invalid('suggestions');
	}

	const rejected: AnalysisRejection[] = [];
	const result: AnalysisResult = {
		summary,
		suggestions: input.suggestions.map((item, index) =>
			parseSuggestionInput(item, index, options, rejected),
		),
	};

	if (input.followUp !== undefined && input.followUp !== null) {
		if (!Array.isArray(input.followUp)) {
			throw invalid('followUp');
		}

		result.followUp = input.followUp.map(parseFollowUp);
	}

	return { result, rejected };
}

/**
 * 只做结构校验的体检结果解析，**不做白名单校验**。
 *
 * 用于恢复已落库的记录（备份包导入）：那时候选集与知识库版本都已不可考，
 * 再校验一遍只会把合法引用误判成幻觉。
 */
export function parseAnalysisResultStructure(input: unknown): AnalysisResult {
	if (!isObject(input)) {
		throw new Error('分析结果必须是对象');
	}

	const summary = readString(input, 'summary', 'summary');

	if (!Array.isArray(input.suggestions)) {
		throw invalid('suggestions');
	}

	const result: AnalysisResult = {
		summary,
		suggestions: input.suggestions.map(parseSuggestionRecord),
	};

	if (input.followUp !== undefined && input.followUp !== null) {
		if (!Array.isArray(input.followUp)) {
			throw invalid('followUp');
		}

		result.followUp = input.followUp.map(parseFollowUp);
	}

	return result;
}

/**
 * 从模型回复里取出 JSON 正文：容忍整体被 ``` 围栏包住、以及前后夹带说明文字。
 * 体检与咨询两种模式共用。
 */
export function extractJson(text: string): string {
	const trimmed = text.trim();
	const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
	const candidate = fenced?.[1]?.trim() ?? trimmed;
	const start = candidate.indexOf('{');
	const end = candidate.lastIndexOf('}');

	if (start === -1 || end <= start) {
		throw new Error('分析结果不是有效的 JSON');
	}

	return candidate.slice(start, end + 1);
}

export function parseAnalysisResultJson(
	text: string,
	options: AnalysisParseOptions,
): ParsedAnalysis {
	let input: unknown;

	try {
		input = JSON.parse(extractJson(text));
	} catch {
		throw new Error('分析结果不是有效的 JSON');
	}

	return parseAnalysisResult(input, options);
}

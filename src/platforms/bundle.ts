import { isPlatform, type Platform } from "../domain/platform";
import { isVerdict, type Submission } from "../domain/submission";
import {
	isFiniteNumber,
	isInteger,
	isObject,
	isValidDateString,
	type UnknownRecord,
} from "./guards";

/**
 * 扩展导出 / 应用导入的交换格式。
 *
 * 三个平台共用同一信封，只靠 `source` 区分来源：
 * - 洛谷走扩展采集（`/record/list` 需同源登录态）；
 * - QOJ 与牛客走扩展内 DOM 抓取（无 CORS 头，页面内无法直连）。
 *
 * 该格式同时是**导入侧的契约**，因此放在 platforms 下与解析逻辑同处，
 * 扩展只负责序列化与下载。
 */

export const EXPORT_SOURCES = ["luogu", "qoj", "nowcoder"] as const;

export type ExportSource = (typeof EXPORT_SOURCES)[number];

/**
 * 采集源 → 平台枚举的唯一映射。
 * 导入时用它校验每条记录的 `platform`，避免把牛客数据标成洛谷。
 */
export const SOURCE_PLATFORM: Record<ExportSource, Platform> = {
	luogu: "Luogu",
	qoj: "QOJ",
	nowcoder: "NowCoder",
};

const sourceSet: ReadonlySet<string> = new Set(EXPORT_SOURCES);

export function isExportSource(value: unknown): value is ExportSource {
	return typeof value === "string" && sourceSet.has(value);
}

export type SubmissionBundle = {
	source: ExportSource;
	/** 采集目标的规范标识：洛谷 uid、QOJ 用户名、牛客 uid，统一按字符串存 */
	handle: string;
	exportedAt: Date;
	submissions: Submission[];
};

export function serializeBundle(
	source: ExportSource,
	handle: string,
	submissions: Submission[],
	exportedAt: Date = new Date(),
): string {
	const bundle: SubmissionBundle = { source, handle, exportedAt, submissions };

	return JSON.stringify(bundle, null, 2);
}

// ---------------------------------------------------------------------------
// 解析
// ---------------------------------------------------------------------------

function invalidSubmission(index: number): Error {
	return new Error(`导入文件中的 submission[${index}] 字段不符合预期`);
}

function parseProblem(
	input: UnknownRecord,
	platform: Platform,
	index: number,
): Submission["problem"] {
	if (!isObject(input.problem)) {
		throw invalidSubmission(index);
	}

	const problem = input.problem;

	if (
		!isPlatform(problem.platform) ||
		typeof problem.id !== "string" ||
		problem.id.length === 0 ||
		typeof problem.name !== "string" ||
		problem.name.length === 0 ||
		!(problem.difficulty === null || isFiniteNumber(problem.difficulty))
	) {
		throw invalidSubmission(index);
	}

	// 同一条记录里 platform 出现两种取值，说明导出侧拼装出错，宁可整包拒绝
	if (problem.platform !== platform) {
		throw invalidSubmission(index);
	}

	return {
		platform: problem.platform,
		id: problem.id,
		name: problem.name,
		difficulty: problem.difficulty,
	};
}

function parseSubmission(
	input: unknown,
	platform: Platform,
	index: number,
): Submission {
	if (!isObject(input)) {
		throw new Error(`导入文件中的 submission[${index}] 必须是对象`);
	}

	if (
		input.platform !== platform ||
		!isInteger(input.submitId) ||
		!(input.submitScore === null || isFiniteNumber(input.submitScore)) ||
		!isValidDateString(input.submitTime) ||
		!(input.submitContest === null || isObject(input.submitContest)) ||
		!isVerdict(input.submitStatus)
	) {
		throw invalidSubmission(index);
	}

	return {
		platform,
		submitId: input.submitId,
		submitTime: new Date(input.submitTime),
		submitStatus: input.submitStatus,
		submitScore: input.submitScore,
		submitContest: input.submitContest,
		problem: parseProblem(input, platform, index),
	};
}

function readHandle(input: UnknownRecord, source: ExportSource): string {
	const handle = input.handle;

	if (typeof handle === "string" && handle.trim() !== "") {
		return handle.trim();
	}

	// 兼容旧版洛谷导出信封：顶层只有一个整数 uid
	if (source === "luogu" && isInteger(input.uid) && input.uid > 0) {
		return String(input.uid);
	}

	throw new Error("导入文件的 handle 必须是非空字符串（旧版洛谷导出可为 uid）");
}

/**
 * 将浏览器扩展导出的 JSON 解析为 Submission 对象
 * @param input - 扩展导出的 JSON 对象（洛谷 / QOJ / 牛客任一来源）
 */
export function parseImportedSubmissions(input: unknown): Submission[] {
	if (!isObject(input)) {
		throw new Error("导入文件必须是对象");
	}

	if (!isExportSource(input.source)) {
		throw new Error(
			`导入文件的 source 必须是 ${EXPORT_SOURCES.join(' / ')} 之一`,
		);
	}

	const source = input.source;
	const platform = SOURCE_PLATFORM[source];

	readHandle(input, source);

	if (!isValidDateString(input.exportedAt)) {
		throw new Error("导入文件的 exportedAt 必须是有效的日期字符串");
	}

	if (!Array.isArray(input.submissions)) {
		throw new Error("导入文件的 submissions 必须是数组");
	}

	return input.submissions.map((record, index) =>
		parseSubmission(record, platform, index),
	);
}

/** 将浏览器扩展导出的 JSON 文本解析为 Submission 对象 */
export function parseImportedSubmissionsJson(text: string): Submission[] {
	let input: unknown;

	try {
		input = JSON.parse(text) as unknown;
	} catch {
		throw new Error("导入文件不是有效的 JSON");
	}

	return parseImportedSubmissions(input);
}

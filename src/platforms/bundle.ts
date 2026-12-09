import { isPlatform, type Platform } from "../domain/platform";
import type { Problem } from "../domain/problem";
import {
	EMPTY_SUBMISSION_METRICS,
	isVerdict,
	type Submission,
	type SubmissionMetrics,
} from "../domain/submission";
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
//
// 下面两个 `parse*Record` 是导入侧唯一的收窄实现，被两条入口共用：
// 1. 扩展信封（`parseImportedSubmissions`）：平台由 `source` 固定；
// 2. 整机备份包（`web/backup-format.ts`）：包内混合多平台，平台取自记录本身。
// 因此它们接收 `path` 而不是下标，也不假设「一包一平台」。
// ---------------------------------------------------------------------------

function invalidRecord(path: string): Error {
	return new Error(`导入文件中的 ${path} 字段不符合预期`);
}

/**
 * 读取题目标签。
 *
 * 缺字段视为「该平台不提供标签」（洛谷 / QOJ / 牛客 / AtCoder 的导出都没有这一项），
 * 归一化为空数组；但字段存在却不是「非空字符串数组」时仍然整包拒绝——
 * 那说明导出侧拼装出错，静默丢弃会让统计悄悄少掉一截。
 */
function readProblemTags(input: UnknownRecord, path: string): string[] {
	const tags = input.tags;

	if (tags === undefined || tags === null) {
		return [];
	}

	if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === "string" && tag !== "")) {
		throw invalidRecord(path);
	}

	return [...tags];
}

/**
 * 收窄单条题目记录。
 *
 * @param path 错误信息里的定位串，如 `submission[3]`、`lists[0].problems[2]`
 * @param expectedPlatform 给出时，记录自身的 platform 必须与之一致
 */
export function parseProblemRecord(
	input: unknown,
	path: string,
	expectedPlatform?: Platform,
): Problem {
	if (!isObject(input)) {
		throw invalidRecord(path);
	}

	if (
		!isPlatform(input.platform) ||
		typeof input.id !== "string" ||
		input.id.length === 0 ||
		typeof input.name !== "string" ||
		input.name.length === 0 ||
		!(input.difficulty === null || isFiniteNumber(input.difficulty))
	) {
		throw invalidRecord(path);
	}

	// 同一条记录里 platform 出现两种取值，说明导出侧拼装出错，宁可整包拒绝
	if (expectedPlatform !== undefined && input.platform !== expectedPlatform) {
		throw invalidRecord(path);
	}

	return {
		platform: input.platform,
		id: input.id,
		name: input.name,
		difficulty: input.difficulty,
		tags: readProblemTags(input, path),
	};
}

/**
 * 收窄执行特征。
 *
 * 与 `readProblemTags` 同样的口径：字段**缺失**视为「该来源不提供」（归一为 null），
 * 因为旧版导出包与整机备份包本来就没有这一块；但字段存在却类型不符时整包拒绝——
 * 那说明导出侧拼装出错，静默丢弃会让统计悄悄少掉一截。
 */
function readSubmissionMetrics(input: UnknownRecord, path: string): SubmissionMetrics {
	const metrics = input.metrics;

	if (metrics === undefined || metrics === null) {
		return EMPTY_SUBMISSION_METRICS;
	}

	if (!isObject(metrics)) {
		throw invalidRecord(`${path}.metrics`);
	}

	const readMetric = (key: keyof SubmissionMetrics): string | number | null => {
		const value = metrics[key];

		if (value === undefined || value === null) {
			return null;
		}

		if (key === 'language') {
			if (typeof value !== 'string') {
				throw invalidRecord(`${path}.metrics.language`);
			}

			return value === '' ? null : value;
		}

		if (!isFiniteNumber(value) || value < 0) {
			throw invalidRecord(`${path}.metrics.${key}`);
		}

		return value;
	};

	return {
		language: readMetric('language') as string | null,
		timeMs: readMetric('timeMs') as number | null,
		memoryKb: readMetric('memoryKb') as number | null,
		codeLength: readMetric('codeLength') as number | null,
	};
}

/**
 * 收窄单条提交记录。
 *
 * @param path 错误信息里的定位串
 * @param expectedPlatform 给出时（扩展信封场景），记录与题目的 platform 都必须与之一致
 */
export function parseSubmissionRecord(
	input: unknown,
	path: string,
	expectedPlatform?: Platform,
): Submission {
	if (!isObject(input)) {
		throw new Error(`导入文件中的 ${path} 必须是对象`);
	}

	if (
		!isPlatform(input.platform) ||
		!isInteger(input.submitId) ||
		!(input.submitScore === null || isFiniteNumber(input.submitScore)) ||
		!isValidDateString(input.submitTime) ||
		!(input.submitContest === null || isObject(input.submitContest)) ||
		!isVerdict(input.submitStatus)
	) {
		throw invalidRecord(path);
	}

	const platform = input.platform;

	if (expectedPlatform !== undefined && platform !== expectedPlatform) {
		throw invalidRecord(path);
	}

	return {
		platform,
		submitId: input.submitId,
		submitTime: new Date(input.submitTime),
		submitStatus: input.submitStatus,
		submitScore: input.submitScore,
		submitContest: input.submitContest,
		problem: parseProblemRecord(input.problem, path, platform),
		metrics: readSubmissionMetrics(input, path),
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
		parseSubmissionRecord(record, `submission[${index}]`, platform),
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

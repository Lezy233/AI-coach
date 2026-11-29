/**
 * 跨平台共用的 JSON 守卫原语。
 *
 * 这里只放与平台无关的基元；平台特有的语义（如 verdict 枚举、
 * 数值状态码映射）留在各自目录的 contract / guards 里。
 * 原 `luogu/guards.ts` 与本文件的重复内容已在此合并。
 */

export type UnknownRecord = Record<string, unknown>;

export function isObject(value: unknown): value is UnknownRecord {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isString(value: unknown): value is string {
	return typeof value === "string";
}

export function isFiniteNumber(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

export function isNullableNumber(value: unknown): value is number | null {
	return value === null || isFiniteNumber(value);
}

export function isInteger(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value);
}

export function isPositiveInteger(value: unknown): value is number {
	return isInteger(value) && value > 0;
}

export function isNonNegativeInteger(value: unknown): value is number {
	return isInteger(value) && value >= 0;
}

export function isNullableObject(
	value: unknown,
): value is UnknownRecord | null {
	return value === null || isObject(value);
}

/**
 * 检查 value 是否符合**带时区**的 ISO 8601 日期时间格式。
 *
 * 无时区的时间串（如牛客 `"2026-11-30 12:00:00"`）不能靠本函数放行，
 * 必须在平台层先补齐偏移量再解析，否则 Safari 会得到 Invalid Date。
 */
export function isValidDateString(value: unknown): value is string {
	if (typeof value !== "string") {
		return false;
	}

	const iso8601DateTime =
		/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

	return iso8601DateTime.test(value) && !Number.isNaN(Date.parse(value));
}

/**
 * 读一个可选的字符串字段：缺失或类型不符都归一为 null，
 * 让调用方只需处理"有值 / 无值"两种情况。
 */
export function readString(
	record: UnknownRecord,
	key: string,
): string | null {
	const value = record[key];

	return isString(value) && value !== "" ? value : null;
}

/** 读一个可选的数字字段；缺失、NaN、Infinity 均归一为 null */
export function readNumber(
	record: UnknownRecord,
	key: string,
): number | null {
	const value = record[key];

	return isFiniteNumber(value) ? value : null;
}

/**
 * 跨平台共用的 JSON 守卫原语。
 *
 * 与 luogu/guards.ts 的区别：这里只保留与平台无关的基元，
 * 平台特有的语义（如 verdict 枚举）留在各自目录里。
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

import {
	isObject,
	readNumber,
	readString,
	type UnknownRecord,
} from "../domain/guards";

export type CodeforcesUser = {
	handle: string;
	rating: number | null;
	maxRating: number | null;
	rank: string | null;
	organization: string | null;
	avatarUrl: string | null;
};

export type CodeforcesUserInfoResult =
	/** user 为 null 表示 `status: OK` 但结果集为空（实测 `handles=!!` 即如此） */
	| { kind: "ok"; user: CodeforcesUser | null }
	| { kind: "failed"; comment: string }
	| { kind: "malformed"; detail: string };

function readUser(record: UnknownRecord): CodeforcesUser | null {
	const handle = readString(record, "handle");

	if (handle === null) {
		return null;
	}

	return {
		handle,
		rating: readNumber(record, "rating"),
		maxRating: readNumber(record, "maxRating"),
		rank: readString(record, "rank"),
		organization: readString(record, "organization"),
		avatarUrl: readString(record, "avatar"),
	};
}

/**
 * 解析 `user.info` 响应。
 *
 * 两种"查不到"的形态都必须当作 not-found，而不是结构异常：
 * - `status: FAILED` + `comment: "handles: User with handle ... not found"`
 * - `status: OK` + `result: []`（实测 `!!` 这类非法 handle 走这个分支）
 */
export function parseUserInfoResponse(
	payload: unknown,
): CodeforcesUserInfoResult {
	if (!isObject(payload)) {
		return { kind: "malformed", detail: "响应不是 JSON 对象" };
	}

	const status = payload.status;

	if (typeof status !== "string") {
		return { kind: "malformed", detail: "缺少 status 字段" };
	}

	if (status === "FAILED") {
		return {
			kind: "failed",
			comment: readString(payload, "comment") ?? "平台未说明原因",
		};
	}

	if (status !== "OK") {
		return { kind: "malformed", detail: `未知 status：${status}` };
	}

	if (!Array.isArray(payload.result)) {
		return { kind: "malformed", detail: "result 不是数组" };
	}

	const first: unknown = payload.result[0];

	if (first === undefined) {
		return { kind: "ok", user: null };
	}

	if (!isObject(first)) {
		return { kind: "malformed", detail: "result[0] 不是对象" };
	}

	const user = readUser(first);

	if (user === null) {
		return { kind: "malformed", detail: "result[0] 缺少 handle" };
	}

	return { kind: "ok", user };
}

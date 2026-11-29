import { isObject, readNumber, readString } from "../domain/guards";

export type AtCoderSubmissionSample = {
	id: number;
	epochSecond: number;
	userId: string;
};

export type AtCoderSubmissionsResult =
	| { kind: "ok"; items: AtCoderSubmissionSample[] }
	| { kind: "malformed"; detail: string };

export type AtCoderAcRankResult =
	| { kind: "ok"; acCount: number; acRank: number | null }
	| { kind: "malformed"; detail: string };

/**
 * 解析 kenkoooo `user/submissions` 响应。
 *
 * 只取校验需要的三个字段；其余（problem_id / result / point / …）留给抓取层，
 * 避免账号校验与提交解析耦合。
 * 缺字段一律判为结构异常，不静默跳过——历史上这里最容易掩盖平台改版。
 */
export function parseSubmissionsResponse(
	payload: unknown,
): AtCoderSubmissionsResult {
	if (!Array.isArray(payload)) {
		return { kind: "malformed", detail: "响应不是数组" };
	}

	const items: AtCoderSubmissionSample[] = [];

	for (const [index, raw] of payload.entries()) {
		if (!isObject(raw)) {
			return { kind: "malformed", detail: `第 ${String(index)} 条不是对象` };
		}

		const id = readNumber(raw, "id");
		const epochSecond = readNumber(raw, "epoch_second");
		const userId = readString(raw, "user_id");

		if (id === null || epochSecond === null || userId === null) {
			return {
				kind: "malformed",
				detail: `第 ${String(index)} 条缺少 id / epoch_second / user_id`,
			};
		}

		items.push({ id, epochSecond, userId });
	}

	return { kind: "ok", items };
}

export function parseAcRankResponse(
	payload: unknown,
): AtCoderAcRankResult {
	if (!isObject(payload)) {
		return { kind: "malformed", detail: "响应不是对象" };
	}

	const count = readNumber(payload, "count");

	if (count === null) {
		return { kind: "malformed", detail: "缺少 count" };
	}

	return { kind: "ok", acCount: count, acRank: readNumber(payload, "rank") };
}

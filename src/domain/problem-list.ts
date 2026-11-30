import type { Problem } from "./problem";

/**
 * 本地题单：用户自己维护的题目集合，不依赖任何 OJ 账号。
 *
 * 与 `analysisLog` 里的建议不同，题单是**用户主动留存**的数据，
 * 因此备份包按 id 做覆盖式恢复，而不是追加。
 */
export type ProblemList = {
	/** 本地标识；导入时按它去重，包内必须唯一 */
	id: string;
	name: string;
	problems: Problem[];
	createdAt: Date;
	updatedAt: Date;
};

/**
 * 生成题单 id。优先用 `crypto.randomUUID`，
 * 非安全上下文（http + 非 localhost）下退回时间戳随机串。
 */
export function createProblemListId(): string {
	const cryptoApi = globalThis.crypto as Crypto | undefined;

	if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === "function") {
		return cryptoApi.randomUUID();
	}

	return `list-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

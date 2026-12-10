import type { ConsultLogEntry } from './storage/db';

/**
 * 咨询记录的会话分组。
 *
 * 落库时是一问一答一条（`consultLog`），但用户感知的是「一次咨询」——
 * 同一个主题下的追问属于同一段对话。分组只做纯计算，不额外维护会话表：
 * 会话 id 存在每条记录上，首问即标题，省掉一层需要保持一致性的数据。
 */

export type ConsultSession = {
	sessionId: string;
	/** 会话标题：首问的截断形式 */
	title: string;
	startedAt: Date;
	updatedAt: Date;
	/** 按时间升序，首问在最后一条 */
	turns: ConsultLogEntry[];
};

/** 会话标题最多取多少个字符 */
const TITLE_MAX_LENGTH = 28;

/**
 * 生成会话 id。优先用 `crypto.randomUUID`，非安全上下文（http + 非 localhost）
 * 下退回时间戳随机串——与 `createProblemListId` 同一套降级策略。
 */
export function createConsultSessionId(): string {
	const cryptoApi = globalThis.crypto as Crypto | undefined;

	if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === 'function') {
		return cryptoApi.randomUUID();
	}

	return `consult-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function consultSessionTitle(question: string): string {
	const flattened = question.replace(/\s+/g, ' ').trim();

	return flattened.length > TITLE_MAX_LENGTH
		? `${flattened.slice(0, TITLE_MAX_LENGTH)}…`
		: flattened;
}

function byTimeAscending(left: ConsultLogEntry, right: ConsultLogEntry): number {
	const byTime = left.createdAt.getTime() - right.createdAt.getTime();

	if (byTime !== 0) {
		return byTime;
	}

	// 同一毫秒内的多条（导入或批量写入）按自增主键兜底，保证顺序稳定
	return (left.id ?? 0) - (right.id ?? 0);
}

/** 按会话分组，最近有更新的会话排在最前 */
export function groupConsultSessions(
	entries: readonly ConsultLogEntry[],
): ConsultSession[] {
	const grouped = new Map<string, ConsultLogEntry[]>();

	for (const entry of entries) {
		const turns = grouped.get(entry.sessionId);

		if (turns === undefined) {
			grouped.set(entry.sessionId, [entry]);
		} else {
			turns.push(entry);
		}
	}

	const sessions: ConsultSession[] = [];

	for (const [sessionId, turns] of grouped) {
		turns.sort(byTimeAscending);

		const first = turns[0];
		const last = turns[turns.length - 1];

		sessions.push({
			sessionId,
			title: consultSessionTitle(first.question),
			startedAt: first.createdAt,
			updatedAt: last.createdAt,
			turns,
		});
	}

	return sessions.sort((left, right) => (
		right.updatedAt.getTime() - left.updatedAt.getTime()
		|| left.sessionId.localeCompare(right.sessionId)
	));
}

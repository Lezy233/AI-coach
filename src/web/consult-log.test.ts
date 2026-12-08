import { describe, expect, it } from 'vitest';
import type { ConsultLogEntry } from './storage/db';
import { consultSessionTitle, groupConsultSessions } from './consult-log';

function turn(
	id: number,
	sessionId: string,
	question: string,
	minute: number,
): ConsultLogEntry {
	return {
		id,
		createdAt: new Date(Date.UTC(2025, 11, 1, 10, minute)),
		sessionId,
		question,
		result: { reply: `${question} 的回答`, problems: [], kbRefs: [], gaps: [] },
		rejected: [],
		inputSummary: '提交 0 / 共 0 条',
	};
}

describe('consultSessionTitle', () => {
	it('折叠空白并截断过长的问题', () => {
		expect(consultSessionTitle('  线段树\n学完了  ')).toBe('线段树 学完了');
		expect(consultSessionTitle('一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十')).toBe(
			'一二三四五六七八九十一二三四五六七八九十一二三四五六七八…',
		);
	});
});

describe('groupConsultSessions', () => {
	it('按会话分组，会话内按时间升序，会话按最后更新时间倒序', () => {
		const sessions = groupConsultSessions([
			turn(1, 'a', '第一问', 0),
			turn(2, 'b', '另一个主题', 5),
			turn(3, 'a', '第二问', 9),
		]);

		expect(sessions.map((session) => session.sessionId)).toStrictEqual(['a', 'b']);
		expect(sessions[0].turns.map((entry) => entry.question)).toStrictEqual(['第一问', '第二问']);
		expect(sessions[0].title).toBe('第一问');
		expect(sessions[0].startedAt.toISOString()).toBe('2025-12-01T10:00:00.000Z');
		expect(sessions[0].updatedAt.toISOString()).toBe('2025-12-01T10:09:00.000Z');
	});

	it('同一时刻的记录按自增主键兜底，顺序稳定', () => {
		const sessions = groupConsultSessions([
			turn(2, 'a', '后写入', 0),
			turn(1, 'a', '先写入', 0),
		]);

		expect(sessions[0].turns.map((entry) => entry.id)).toStrictEqual([1, 2]);
	});

	it('没有记录时返回空数组', () => {
		expect(groupConsultSessions([])).toStrictEqual([]);
	});
});

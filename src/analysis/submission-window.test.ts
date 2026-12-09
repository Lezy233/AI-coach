import { describe, expect, it } from 'vitest';
import type { Submission } from '../domain/submission';
import { EMPTY_SUBMISSION_METRICS } from '../domain/submission';
import { pickRecentSubmissions, sortByRecency } from './submission-window';

function makeSubmission(overrides: Partial<Submission>): Submission {
	return {
		platform: 'Luogu',
		submitId: 1,
		submitTime: new Date('2025-11-01T00:00:00.000Z'),
		submitStatus: 'AC',
		submitScore: 100,
		submitContest: null,
		metrics: EMPTY_SUBMISSION_METRICS,
		problem: {
			platform: 'Luogu',
			id: 'P1001',
			name: 'A+B Problem',
			difficulty: 1,
			tags: [],
		},
		...overrides,
	};
}

describe('sortByRecency', () => {
	it('按提交时间从近到远排序', () => {
		const sorted = sortByRecency([
			makeSubmission({ submitId: 1, submitTime: new Date('2025-11-01T00:00:00.000Z') }),
			makeSubmission({ submitId: 2, submitTime: new Date('2025-11-03T00:00:00.000Z') }),
			makeSubmission({ submitId: 3, submitTime: new Date('2025-11-02T00:00:00.000Z') }),
		]);

		expect(sorted.map((item) => item.submitId)).toStrictEqual([2, 3, 1]);
	});

	it('同一时刻按平台与提交编号兜底，结果与输入顺序无关', () => {
		const sameTime = new Date('2025-11-01T00:00:00.000Z');
		const records = [
			makeSubmission({ submitId: 2, submitTime: sameTime }),
			makeSubmission({ submitId: 1, submitTime: sameTime }),
			makeSubmission({ submitId: 3, submitTime: sameTime, platform: 'Codeforces' }),
		];

		const forward = sortByRecency(records).map((item) => `${item.platform}/${String(item.submitId)}`);
		const reversed = sortByRecency([...records].reverse())
			.map((item) => `${item.platform}/${String(item.submitId)}`);

		// 兜底键不是可选的：预算裁剪停在边界上时，顺序不稳定会让注入内容悄悄变化
		expect(forward).toStrictEqual(['Codeforces/3', 'Luogu/1', 'Luogu/2']);
		expect(reversed).toStrictEqual(forward);
	});

	it('不修改传入的数组', () => {
		const records = [
			makeSubmission({ submitId: 1, submitTime: new Date('2025-11-01T00:00:00.000Z') }),
			makeSubmission({ submitId: 2, submitTime: new Date('2025-11-03T00:00:00.000Z') }),
		];

		sortByRecency(records);

		expect(records.map((item) => item.submitId)).toStrictEqual([1, 2]);
	});
});

describe('pickRecentSubmissions', () => {
	const records = [
		makeSubmission({ submitId: 1, submitTime: new Date('2025-11-01T00:00:00.000Z') }),
		makeSubmission({ submitId: 2, submitTime: new Date('2025-11-02T00:00:00.000Z') }),
		makeSubmission({ submitId: 3, submitTime: new Date('2025-11-03T00:00:00.000Z') }),
	];

	it('取最近 N 条', () => {
		expect(pickRecentSubmissions(records, 2).map((item) => item.submitId)).toStrictEqual([3, 2]);
	});

	it('上限为 0 或负数时返回空数组', () => {
		expect(pickRecentSubmissions(records, 0)).toStrictEqual([]);
		expect(pickRecentSubmissions(records, -1)).toStrictEqual([]);
	});

	it('上限超过总数时原样返回全部', () => {
		expect(pickRecentSubmissions(records, 99).map((item) => item.submitId)).toStrictEqual([3, 2, 1]);
	});
});

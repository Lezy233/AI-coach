import { describe, expect, it } from 'vitest';
import type { Problem } from './problem';
import type { ProblemList } from './problem-list';
import { EMPTY_SUBMISSION_METRICS, type Submission } from './submission';
import { computeListProgress } from './list-progress';

function makeList(problems: Problem[]): ProblemList {
	return {
		id: 'list-1',
		name: '测试题单',
		problems,
		createdAt: new Date('2025-12-01T00:00:00.000Z'),
		updatedAt: new Date('2025-12-01T00:00:00.000Z'),
	};
}

function makeSubmission(
	overrides: Partial<Submission> & { problem?: Problem } = {},
): Submission {
	return {
		platform: 'Luogu',
		submitId: 1,
		submitTime: new Date('2025-12-01T00:00:00.000Z'),
		submitStatus: 'WA',
		submitScore: null,
		submitContest: null,
		problem: { platform: 'Luogu', id: 'P1001', name: '', difficulty: null, tags: [] },
		metrics: EMPTY_SUBMISSION_METRICS,
		...overrides,
	};
}

const luoguP1001: Problem = {
	platform: 'Luogu',
	id: 'P1001',
	name: '',
	difficulty: null,
	tags: [],
};

const luoguP1002: Problem = {
	platform: 'Luogu',
	id: 'P1002',
	name: '',
	difficulty: null,
	tags: [],
};

const codeforces1234B: Problem = {
	platform: 'Codeforces',
	id: '1234B',
	name: '',
	difficulty: null,
	tags: [],
};

describe('computeListProgress', () => {
	it('未做过的题 attempts 为 0、无最近提交时间', () => {
		const progress = computeListProgress(
			makeList([luoguP1001, luoguP1002]),
			[],
		);

		expect(progress.items).toStrictEqual([
			{ problem: luoguP1001, attempts: 0, accepted: false, lastSubmitTime: null },
			{ problem: luoguP1002, attempts: 0, accepted: false, lastSubmitTime: null },
		]);
		expect(progress).toMatchObject({ solved: 0, attempted: 0, total: 2 });
	});

	it('WA 之后 AC 记为通过，最近提交时间取最晚一次', () => {
		const earlier = new Date('2025-12-01T08:00:00.000Z');
		const later = new Date('2025-12-01T09:30:00.000Z');

		const progress = computeListProgress(makeList([luoguP1001]), [
			makeSubmission({ submitId: 2, submitStatus: 'AC', submitTime: later }),
			makeSubmission({ submitId: 1, submitStatus: 'WA', submitTime: earlier }),
		]);

		expect(progress.items).toHaveLength(1);
		expect(progress.items[0]).toMatchObject({
			attempts: 2,
			accepted: true,
			lastSubmitTime: later,
		});
		expect(progress).toMatchObject({ solved: 1, attempted: 1, total: 1 });
	});

	it('AC 之后又 WA 仍然算已通过（存在 AC 即可）', () => {
		const progress = computeListProgress(makeList([luoguP1001]), [
			makeSubmission({ submitId: 1, submitStatus: 'AC' }),
			makeSubmission({
				submitId: 2,
				submitStatus: 'WA',
				submitTime: new Date('2025-12-02T00:00:00.000Z'),
			}),
		]);

		expect(progress.items[0].accepted).toBe(true);
		expect(progress.items[0].attempts).toBe(2);
		expect(progress.items[0].lastSubmitTime).toStrictEqual(
			new Date('2025-12-02T00:00:00.000Z'),
		);
	});

	it('同 id 跨平台不得互相计入', () => {
		const progress = computeListProgress(
			makeList([luoguP1001, codeforces1234B]),
			[
				// 平台不同、id 字符串与洛谷题相同
				makeSubmission({
					submitId: 1,
					platform: 'Codeforces',
					submitStatus: 'AC',
					problem: { platform: 'Codeforces', id: 'P1001', name: '', difficulty: null, tags: [] },
				}),
				// 平台不同、id 字符串与 Codeforces 题相同
				makeSubmission({
					submitId: 2,
					platform: 'Luogu',
					submitStatus: 'AC',
					problem: { platform: 'Luogu', id: '1234B', name: '', difficulty: null, tags: [] },
				}),
			],
		);

		expect(progress.items).toStrictEqual([
			{ problem: luoguP1001, attempts: 0, accepted: false, lastSubmitTime: null },
			{ problem: codeforces1234B, attempts: 0, accepted: false, lastSubmitTime: null },
		]);
		expect(progress).toMatchObject({ solved: 0, attempted: 0, total: 2 });
	});

	it('同平台同 id 正常匹配，题单外的提交被忽略', () => {
		const progress = computeListProgress(makeList([codeforces1234B]), [
			makeSubmission({
				submitId: 1,
				platform: 'Codeforces',
				submitStatus: 'AC',
				problem: codeforces1234B,
			}),
			makeSubmission({
				submitId: 2,
				platform: 'Codeforces',
				submitStatus: 'AC',
				problem: { platform: 'Codeforces', id: '9999Z', name: '', difficulty: null, tags: [] },
			}),
		]);

		expect(progress.items[0]).toMatchObject({ attempts: 1, accepted: true });
		expect(progress).toMatchObject({ solved: 1, attempted: 1, total: 1 });
	});

	it('汇总 solved/attempted 并保持题单顺序', () => {
		const progress = computeListProgress(
			makeList([luoguP1002, luoguP1001]),
			[
				makeSubmission({ submitId: 1, submitStatus: 'WA' }),
				makeSubmission({ submitId: 2, submitStatus: 'TLE' }),
			],
		);

		expect(progress.items.map(({ problem }) => problem.id)).toStrictEqual([
			'P1002',
			'P1001',
		]);
		expect(progress).toMatchObject({ solved: 0, attempted: 1, total: 2 });
	});

	it('题单内重复题目按 platform + id 去重，不重复计入总数', () => {
		const progress = computeListProgress(
			makeList([luoguP1001, luoguP1001]),
			[makeSubmission({ submitId: 1, submitStatus: 'AC' })],
		);

		expect(progress.items).toHaveLength(1);
		expect(progress.items[0].attempts).toBe(1);
		expect(progress).toMatchObject({ solved: 1, attempted: 1, total: 1 });
	});
});

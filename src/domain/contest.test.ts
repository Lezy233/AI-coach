import { describe, expect, it } from 'vitest';
import { EMPTY_SUBMISSION_METRICS, type Submission } from './submission';
import { readContestKey, readContestParticipation } from './contest';

function makeSubmission(overrides: Partial<Submission> = {}): Submission {
	return {
		platform: 'Luogu',
		submitId: 1,
		submitTime: new Date('2025-01-01T00:00:00.000Z'),
		submitStatus: 'AC',
		submitScore: 100,
		submitContest: null,
		problem: {
			platform: 'Luogu',
			id: 'P1001',
			name: 'A+B Problem',
			difficulty: 1,
			tags: [],
		},
		metrics: EMPTY_SUBMISSION_METRICS,
		...overrides,
	};
}

describe('readContestParticipation', () => {
	it('洛谷：contest 为 null 即练习提交', () => {
		expect(readContestParticipation(makeSubmission())).toBe('practice');
	});

	it('洛谷：contest 非空且在结束时间之前即赛内提交', () => {
		const submission = makeSubmission({
			submitTime: new Date('2024-11-14T04:34:25.000Z'),
			submitContest: {
				id: 212015,
				startTime: 1730883049,
				endTime: 1736780400,
				name: 'NOV13',
			},
		});

		expect(readContestParticipation(submission)).toBe('contest');
	});

	it('洛谷：挂着比赛 id 但晚于 endTime 视为赛后补题', () => {
		const submission = makeSubmission({
			submitTime: new Date('2025-01-14T04:34:25.000Z'),
			submitContest: {
				id: 212015,
				startTime: 1730883049,
				endTime: 1736780400,
				name: 'NOV13',
			},
		});

		expect(readContestParticipation(submission)).toBe('practice');
	});

	it('洛谷：contest 缺 endTime 时按赛内处理，不臆测', () => {
		const submission = makeSubmission({ submitContest: { id: 212015 } });

		expect(readContestParticipation(submission)).toBe('contest');
	});

	it('Codeforces：participantType 区分赛内 / VP / 打星 / 练习', () => {
		const cases: [string, string][] = [
			['CONTESTANT', 'contest'],
			['VIRTUAL', 'virtual'],
			['OUT_OF_COMPETITION', 'out-of-competition'],
			['PRACTICE', 'practice'],
		];

		for (const [participantType, expected] of cases) {
			const submission = makeSubmission({
				platform: 'Codeforces',
				submitContest: { contestId: 1900, participantType },
				problem: {
					platform: 'Codeforces',
					id: '1900A',
					name: 'A',
					difficulty: 800,
					tags: [],
				},
			});

			expect(readContestParticipation(submission)).toBe(expected);
		}
	});

	it('Codeforces：缺 author 或未知 participantType 一律 unknown，不当成练习', () => {
		const missing = makeSubmission({
			platform: 'Codeforces',
			submitContest: null,
			problem: { platform: 'Codeforces', id: '1900A', name: 'A', difficulty: 800, tags: [] },
		});
		const unknownType = makeSubmission({
			platform: 'Codeforces',
			submitContest: { contestId: 1900, participantType: 'MANAGER' },
			problem: { platform: 'Codeforces', id: '1900A', name: 'A', difficulty: 800, tags: [] },
		});

		expect(readContestParticipation(missing)).toBe('unknown');
		expect(readContestParticipation(unknownType)).toBe('unknown');
	});

	it('AtCoder / QOJ / 牛客：contestId 只是题目归属，一律 unknown', () => {
		const atCoder = makeSubmission({
			platform: 'AtCoder',
			submitContest: { contestId: 'abc300' },
			problem: { platform: 'AtCoder', id: 'abc300_a', name: 'A', difficulty: null, tags: [] },
		});
		const qoj = makeSubmission({
			platform: 'QOJ',
			submitContest: { contestId: 1821 },
			problem: { platform: 'QOJ', id: '9545', name: 'Magical Set', difficulty: null, tags: [] },
		});
		const nowCoder = makeSubmission({
			platform: 'NowCoder',
			submitContest: null,
			problem: { platform: 'NowCoder', id: '285347', name: '三角谜题', difficulty: null, tags: [] },
		});

		expect(readContestParticipation(atCoder)).toBe('unknown');
		expect(readContestParticipation(qoj)).toBe('unknown');
		expect(readContestParticipation(nowCoder)).toBe('unknown');
	});
});

describe('readContestKey', () => {
	it('洛谷取 contest.id，Codeforces 取 contestId，且带平台前缀', () => {
		expect(
			readContestKey(makeSubmission({ submitContest: { id: 212015, name: 'NOV13' } })),
		).toBe('Luogu:212015');

		expect(
			readContestKey(
				makeSubmission({
					platform: 'Codeforces',
					submitContest: { contestId: 1900, participantType: 'CONTESTANT' },
				}),
			),
		).toBe('Codeforces:1900');
	});

	it('无法判定或缺比赛 id 时返回 null', () => {
		expect(readContestKey(makeSubmission())).toBeNull();
		expect(
			readContestKey(
				makeSubmission({
					platform: 'AtCoder',
					submitContest: { contestId: 'abc300' },
				}),
			),
		).toBeNull();
	});
});

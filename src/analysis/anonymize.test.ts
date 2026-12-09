import { describe, expect, it } from 'vitest';
import { EMPTY_SUBMISSION_METRICS, type Submission } from '../domain/submission';
import { redactSubmissions, submissionPseudonym } from './anonymize';

function makeSubmission(overrides: Partial<Submission> = {}): Submission {
	return {
		platform: 'Luogu',
		submitId: 246874350,
		submitTime: new Date('2025-11-12T12:16:19.000Z'),
		submitStatus: 'AC',
		submitScore: 100,
		submitContest: null,
		problem: {
			platform: 'Luogu',
			id: 'T684525',
			name: '隔墙花影旧相知',
			difficulty: 1,
			tags: [],
		},
		metrics: EMPTY_SUBMISSION_METRICS,
		...overrides,
	};
}

describe('submissionPseudonym', () => {
	it('形如 S + 12 位十六进制', () => {
		expect(submissionPseudonym(makeSubmission())).toMatch(/^S[0-9a-f]{12}$/);
	});

	it('同一条提交总是得到同一个伪 ID', () => {
		expect(submissionPseudonym(makeSubmission())).toBe(
			submissionPseudonym(makeSubmission()),
		);
	});

	it('提交编号不同则伪 ID 不同', () => {
		expect(submissionPseudonym(makeSubmission({ submitId: 1 }))).not.toBe(
			submissionPseudonym(makeSubmission({ submitId: 2 })),
		);
	});

	it('平台不同、编号相同也得到不同伪 ID', () => {
		expect(submissionPseudonym(makeSubmission({ platform: 'Luogu' }))).not.toBe(
			submissionPseudonym(makeSubmission({ platform: 'Codeforces' })),
		);
	});

	it('伪 ID 不包含真实提交编号', () => {
		const pseudonym = submissionPseudonym(makeSubmission({ submitId: 246874350 }));

		expect(pseudonym).not.toContain('246874350');
	});
});

describe('redactSubmissions', () => {
	it('替换 submitId 为 pseudonym，其余字段原样保留', () => {
		const [record] = redactSubmissions([makeSubmission()]);

		expect(record).toStrictEqual({
			pseudonym: submissionPseudonym(makeSubmission()),
			platform: 'Luogu',
			submitTime: '2025-11-12T12:16:19.000Z',
			submitStatus: 'AC',
			submitScore: 100,
			submitContest: null,
			problem: {
				platform: 'Luogu',
				id: 'T684525',
				name: '隔墙花影旧相知',
				difficulty: 1,
				tags: [],
			},
		});
		expect(record).not.toHaveProperty('submitId');
	});

	it('保持输入顺序，且不修改原数组', () => {
		const input = [
			makeSubmission({ submitId: 2 }),
			makeSubmission({ submitId: 1 }),
		];
		const output = redactSubmissions(input);

		expect(output.map((record) => record.pseudonym)).toStrictEqual([
			submissionPseudonym(input[0]),
			submissionPseudonym(input[1]),
		]);
		expect(input.map((item) => item.submitId)).toStrictEqual([2, 1]);
	});

	it('比赛信息保留：补题与赛制分析需要它', () => {
		const contest = { name: 'XCPC 新生赛', id: 'xcpc-2026' };
		const [record] = redactSubmissions([
			makeSubmission({ submitContest: contest }),
		]);

		expect(record.submitContest).toStrictEqual(contest);
	});

	it('空输入返回空数组', () => {
		expect(redactSubmissions([])).toStrictEqual([]);
	});
});

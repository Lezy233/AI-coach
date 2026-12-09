import { describe, expect, it } from 'vitest';
import { EMPTY_SUBMISSION_METRICS, type Submission } from '../domain/submission';
import { normalizeSubmission } from './submission-store';

function legacyRow(): Submission {
  // 库里留下的旧记录：Problem.tags 字段出现之前写入，没有这个键
  return {
    platform: 'Codeforces',
    submitId: 1,
    submitTime: new Date('2025-01-01T00:00:00.000Z'),
    submitStatus: 'AC',
    submitScore: null,
    submitContest: null,
    metrics: EMPTY_SUBMISSION_METRICS,
    problem: {
      platform: 'Codeforces',
      id: '1A',
      name: 'Theatre Square',
      difficulty: 800,
    } as Submission['problem'],
  };
}

describe('normalizeSubmission', () => {
  it('给缺 tags 的旧记录补空数组，且不改写原对象', () => {
    const row = legacyRow();
    const normalized = normalizeSubmission(row);

    expect(normalized.problem.tags).toStrictEqual([]);
    expect('tags' in row.problem).toBe(false);
    expect(normalized).not.toBe(row);
  });

  it('已有 tags 的记录原样返回', () => {
    const row: Submission = {
      ...legacyRow(),
      problem: {
        platform: 'Codeforces',
        id: '1A',
        name: 'Theatre Square',
        difficulty: 800,
        tags: ['greedy'],
      },
    };

    expect(normalizeSubmission(row)).toBe(row);
  });
});

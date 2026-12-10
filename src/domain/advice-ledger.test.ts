import { describe, expect, it } from 'vitest';
import type { AnalysisResult } from './analysis';
import { ADVICE_LEDGER_LIMIT, buildAdviceLedger } from './advice-ledger';

function makeResult(
	titles: string[],
	followUp?: AnalysisResult['followUp'],
): AnalysisResult {
	return {
		summary: '总结',
		suggestions: titles.map((title) => ({
			category: 'other' as const,
			title,
			relatedProblems: [],
			basis: '依据',
		})),
		...(followUp === undefined ? {} : { followUp }),
	};
}

describe('buildAdviceLedger', () => {
	it('空历史得到空台账', () => {
		expect(buildAdviceLedger([])).toStrictEqual([]);
	});

	it('跨轮次去重：同一标题只占一条，timesGiven 累加', () => {
		const ledger = buildAdviceLedger([
			{ createdAt: new Date('2025-11-01T00:00:00.000Z'), result: makeResult(['补线段树懒标记']) },
			{ createdAt: new Date('2025-11-08T00:00:00.000Z'), result: makeResult(['补线段树懒标记', '打一场 CF']) },
		]);

		expect(ledger).toHaveLength(2);
		expect(ledger.find((entry) => entry.title === '补线段树懒标记')).toMatchObject({
			timesGiven: 2,
			firstGivenDate: '2025-11-01',
			lastGivenDate: '2025-11-08',
		});
	});

	it('标题大小写与空白差异不产生重复条目', () => {
		const ledger = buildAdviceLedger([
			{ createdAt: new Date('2025-11-01T00:00:00.000Z'), result: makeResult(['补 线段树 懒标记']) },
			{ createdAt: new Date('2025-11-08T00:00:00.000Z'), result: makeResult(['补 线段树   懒标记']) },
		]);

		expect(ledger).toHaveLength(1);
		expect(ledger[0].timesGiven).toBe(2);
	});

	it('跟进状态取最近一轮 followUp，匹配不上时保持 null', () => {
		const ledger = buildAdviceLedger([
			{
				createdAt: new Date('2025-11-01T00:00:00.000Z'),
				result: makeResult(['补线段树懒标记'], [
					{ suggestionRef: '补线段树懒标记', status: 'not-done', comments: '' },
				]),
			},
			{
				createdAt: new Date('2025-11-08T00:00:00.000Z'),
				result: makeResult(['补线段树懒标记'], [
					{ suggestionRef: '补线段树懒标记', status: 'in-progress', comments: '' },
				]),
			},
			{
				createdAt: new Date('2025-11-15T00:00:00.000Z'),
				result: makeResult(['补线段树懒标记']),
			},
		]);

		expect(ledger[0].lastStatus).toBe('in-progress');
	});

	it('从未被跟进过的建议保持 null，不臆测状态', () => {
		const ledger = buildAdviceLedger([
			{ createdAt: new Date('2025-11-01T00:00:00.000Z'), result: makeResult(['打一场 CF']) },
		]);

		expect(ledger[0].lastStatus).toBeNull();
	});

	it('按最近给出时间降序，并受条数上限约束', () => {
		const history = Array.from({ length: ADVICE_LEDGER_LIMIT + 5 }, (_, index) => ({
			createdAt: new Date(Date.UTC(2025, 10, 1 + index)),
			result: makeResult([`建议 ${String(index)}`]),
		}));

		const ledger = buildAdviceLedger(history);

		expect(ledger).toHaveLength(ADVICE_LEDGER_LIMIT);
		expect(ledger[0].title).toBe(`建议 ${String(ADVICE_LEDGER_LIMIT + 4)}`);
	});

	it('limit 为 0 时返回空数组', () => {
		const ledger = buildAdviceLedger(
			[{ createdAt: new Date('2025-11-01T00:00:00.000Z'), result: makeResult(['建议']) }],
			0,
		);

		expect(ledger).toStrictEqual([]);
	});
});

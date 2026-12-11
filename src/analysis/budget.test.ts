import { describe, expect, it } from 'vitest';
import {
	BUDGET_GUARD_RATIO,
	EXPANSION_BUDGET_RATIO,
	buildBudgetReport,
	estimateTokens,
	formatOverBudgetMessage,
	formatTokenUsage,
	measureMessages,
	pickWithinBudget,
	resolveVariableBudget,
} from './budget';
import type { ChatMessage } from './client';

const messages: ChatMessage[] = [
	{ role: 'system', content: 'a'.repeat(40) },
	{ role: 'user', content: 'b'.repeat(80) },
];

describe('estimateTokens', () => {
	it('按字符数 / 4 向上取整', () => {
		expect(estimateTokens('')).toBe(0);
		expect(estimateTokens('abcd')).toBe(1);
		expect(estimateTokens('abcde')).toBe(2);
	});

	it('measureMessages 累加全部消息', () => {
		expect(measureMessages(messages)).toBe(30);
	});
});

describe('resolveVariableBudget', () => {
	it('未设置或非法的预算视为没有约束', () => {
		expect(resolveVariableBudget(undefined, 1_000)).toBeNull();
		expect(resolveVariableBudget(Number.NaN, 1_000)).toBeNull();
		expect(resolveVariableBudget(0, 1_000)).toBeNull();
		expect(resolveVariableBudget(-5, 1_000)).toBeNull();
	});

	it('按安全线打折后扣掉固定成本，下限为 0', () => {
		// 目标线与 overBudget 的判定门槛是同一条，否则「按预算填满却被自己拦住」
		expect(resolveVariableBudget(10_000, 4_000)).toBe(5_000);
		expect(resolveVariableBudget(10_000, 9_500)).toBe(0);
		expect(resolveVariableBudget(1_000, 4_000)).toBe(0);
	});
});

describe('pickWithinBudget', () => {
	const items = [10, 10, 10, 10];

	it('预算为 null 时不裁剪', () => {
		expect(pickWithinBudget(items, null, () => 1)).toStrictEqual(items);
	});

	it('取能装下的最长前缀', () => {
		expect(pickWithinBudget(items, 25, () => 10)).toStrictEqual([10, 10]);
		expect(pickWithinBudget(items, 30, () => 10)).toStrictEqual([10, 10, 10]);
	});

	it('装不下任何一条时返回空数组', () => {
		expect(pickWithinBudget(items, 9, () => 10)).toStrictEqual([]);
	});

	it('命中上限就停止，而不是跳过去挑更小的', () => {
		// 第二条超预算、第三条很小：跳着挑会得到 [1, 1]，但那会让注入的时间分布失真
		const mixed = [10, 100, 1];

		expect(pickWithinBudget(mixed, 15, (item) => item)).toStrictEqual([10]);
	});
});

describe('buildBudgetReport', () => {
	it('没给预算时既不裁剪也不判定超预算', () => {
		const report = buildBudgetReport({
			budget: undefined,
			messages,
			injectedSubmissions: 3,
			totalSubmissions: 9,
		});

		expect(report.budget).toBeNull();
		expect(report.overBudget).toBe(false);
		expect(report.estimatedTokens).toBe(30);
	});

	it('估算超过预算的安全线才判超预算', () => {
		const within = buildBudgetReport({
			budget: 100,
			messages,
			injectedSubmissions: 3,
			totalSubmissions: 9,
		});
		const over = buildBudgetReport({
			budget: 20,
			messages,
			injectedSubmissions: 0,
			totalSubmissions: 9,
		});

		expect(within.overBudget).toBe(false);
		expect(over.overBudget).toBe(true);
		// 安全线是预算的 90%：30 token 在 100 预算内、但在 20 预算外
		expect(BUDGET_GUARD_RATIO).toBe(0.9);
	});
});

describe('formatOverBudgetMessage', () => {
	it('把估算值、预算、安全线与裁剪结果一次说清，并给出出路', () => {
		const message = formatOverBudgetMessage({
			budget: 20_000,
			estimatedTokens: 31_000,
			overBudget: true,
			injectedSubmissions: 120,
			totalSubmissions: 2_000,
		});

		expect(message).toContain('31,000');
		expect(message).toContain('20,000');
		expect(message).toContain('120 / 2,000');
		expect(message).toContain('上下文预算');
		expect(message).toContain('上下文窗口更大的模型');
	});

	it('没有预算时只报告估算值与裁剪结果', () => {
		const message = formatOverBudgetMessage({
			budget: null,
			estimatedTokens: 31_000,
			overBudget: false,
			injectedSubmissions: 60,
			totalSubmissions: 2_000,
		});

		expect(message).toContain('31,000');
		expect(message).toContain('60 / 2,000');
		expect(message).not.toContain('超出');
	});
});

describe('分配比例', () => {
	it('题单展开占比保持既有取值', () => {
		expect(EXPANSION_BUDGET_RATIO).toBe(0.35);
	});
});

describe('formatTokenUsage', () => {
	it('把真实用量与同一份输入的粗估值并排', () => {
		const text = formatTokenUsage({
			usage: { promptTokens: 2_431, completionTokens: 780, totalTokens: 3_211 },
			estimatedInputTokens: 1_085,
		});

		expect(text).toContain('prompt 2,431');
		expect(text).toContain('completion 780');
		expect(text).toContain('total 3,211');
		expect(text).toContain('估算 prompt 1,085');
		// 中文输入下实际远高于 chars/4 的估算，这里要能一眼看出倍数
		expect(text).toContain('2.2 倍');
	});

	it('没有估算值时只显示实际用量', () => {
		const text = formatTokenUsage({
			usage: { promptTokens: 1_000, completionTokens: 20 },
		});

		expect(text).toBe('实际 prompt 1,000 · completion 20');
	});

	it('缺 prompt 用量时不算倍数（只有 completion 也算数）', () => {
		const text = formatTokenUsage({
			usage: { completionTokens: 20 },
			estimatedInputTokens: 500,
		});

		expect(text).toBe('实际 completion 20');
	});

	it('估算值为 0 时不出现除零倍数', () => {
		const text = formatTokenUsage({
			usage: { promptTokens: 40 },
			estimatedInputTokens: 0,
		});

		expect(text).toBe('实际 prompt 40（估算 prompt 0）');
	});
});

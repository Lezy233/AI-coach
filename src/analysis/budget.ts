import type { ChatMessage, TokenUsage } from './client';

/**
 * 注入预算：把「这次能发多少 token」拆成**固定成本**与**可变成本**。
 *
 * 过去 `contextBudget` 只流向知识库的题单展开（`kb-retrieve.ts`），而提交记录小节是
 * 无上限的全量 JSON——固定成本反而是规模最大的一项，却完全不受预算约束。
 * 结果是：预算充足与否只影响「能展开几个题单」，真正会把请求撑爆的提交记录没人管。
 *
 * 这里把预算拆成三段，组装层按顺序花：
 * 1. **固定成本**——system 提示、画像、目标、统计、台账、上一轮结果。不可裁剪，先扣掉；
 * 2. **题单展开**——按 `EXPANSION_BUDGET_RATIO` 划一块，展开规模由 `kb-retrieve` 决定；
 * 3. **提交记录**——剩下全部给它，按预算从最近一条往前填，填满为止。
 *
 * 顺序不能换：题单展开的实际占用要等检索完才知道，先划一块上限、量出真实用量，
 * 再把余量全给提交记录——题单没展开时提交记录能拿满，反之也不会把题单挤掉。
 */

/**
 * 粗估口径：字符数 / 4。
 *
 * 与 `PromptInspectorPanel` 既有的粗估保持一致，只用于判断量级与裁剪，
 * 不是精确分词。JSON 与中文的实际 token 数会偏高，因此 `BUDGET_GUARD_RATIO`
 * 留了余量。
 */
export const CHARS_PER_TOKEN = 4;

export function estimateTokens(text: string): number {
	return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/**
 * 展开的题目清单最多占用「可变预算」的比例。
 *
 * 与旧实现的比例一致：题单展开决定「能推荐哪些题」，是推荐质量的主要变量，
 * 不能被提交记录挤掉；但它也只是三个可变项之一。
 */
export const EXPANSION_BUDGET_RATIO = 0.35;

/**
 * 估算超过预算的这个比例就视为超预算。
 *
 * 留出的 10% 用来吸收两件事：「字符数 / 4」对 JSON 与中文的偏差，以及没被逐条计入的
 * 小节标题与围栏开销。
 *
 * 这个比例同时也是**分配的目标线**：`resolveVariableBudget` 按它打折，
 * 因此「装配出来的内容」与「判定超预算的门槛」是同一条线——否则会出现
 * 「按预算填满、却被自己的安全线拦住」的荒谬结果，超预算拦截就永远只会误报。
 */
export const BUDGET_GUARD_RATIO = 0.9;

export type BudgetReport = {
	/**
	 * 本次生效的注入预算；`null` 表示调用方没给预算。
	 * 没给预算时既不裁剪也不拦截——预算是可选的收紧旋钮，不是新的默认值。
	 */
	budget: number | null;
	/** 按 `estimateTokens` 估算的输入总量（全部消息） */
	estimatedTokens: number;
	/** 是否超过 `budget * BUDGET_GUARD_RATIO` */
	overBudget: boolean;
	/** 实际注入的提交记录条数 */
	injectedSubmissions: number;
	/** 本机提交记录总数 */
	totalSubmissions: number;
};

/**
 * 扣掉固定成本后留给可变部分的预算。
 *
 * 目标线是 `budget * BUDGET_GUARD_RATIO`，与 `overBudget` 的判定门槛一致：
 * 装配结果按这条线填，就不会再被自己的安全线拦住。
 *
 * `undefined` / 非有限值 / 非正数都视为「没给预算」，返回 `null`。
 * 这与既有语义一致：未设置预算时按常量上限展开，不裁剪、不拦截。
 */
export function resolveVariableBudget(
	budget: number | undefined,
	fixedTokens: number,
): number | null {
	if (budget === undefined || !Number.isFinite(budget) || budget <= 0) {
		return null;
	}

	return Math.max(0, Math.floor(budget * BUDGET_GUARD_RATIO) - fixedTokens);
}

/** 估算一组消息的输入总量 */
export function measureMessages(messages: readonly ChatMessage[]): number {
	return messages.reduce((sum, message) => sum + estimateTokens(message.content), 0);
}

/**
 * 按预算从前往后取前缀。
 *
 * `items` 必须已按重要性降序排好（提交记录即「时间从近到远」）。
 * 命中预算上限就**停止**而不是跳过继续找——跳着挑会让注入的时间分布失真，
 * 模型会误以为用户「最近只做了这几道、然后跳到很久以前」，比少给几条更糟。
 *
 * `budgetTokens` 为 `null` 表示不裁剪，原样返回。
 */
export function pickWithinBudget<T>(
	items: readonly T[],
	budgetTokens: number | null,
	measureTokens: (item: T) => number,
): T[] {
	if (budgetTokens === null) {
		return [...items];
	}

	const picked: T[] = [];
	let used = 0;

	for (const item of items) {
		const cost = measureTokens(item);

		if (used + cost > budgetTokens) {
			break;
		}

		picked.push(item);
		used += cost;
	}

	return picked;
}

export function buildBudgetReport({
	budget,
	messages,
	injectedSubmissions,
	totalSubmissions,
}: {
	budget: number | undefined;
	messages: readonly ChatMessage[];
	injectedSubmissions: number;
	totalSubmissions: number;
}): BudgetReport {
	const estimatedTokens = measureMessages(messages);
	const hasBudget = budget !== undefined && Number.isFinite(budget) && budget > 0;

	return {
		budget: hasBudget ? budget : null,
		estimatedTokens,
		overBudget: hasBudget && estimatedTokens > budget * BUDGET_GUARD_RATIO,
		injectedSubmissions,
		totalSubmissions,
	};
}

function formatTokens(value: number): string {
	return Math.round(value).toLocaleString('en-US');
}

/**
 * 把「服务商回报的真实用量」与「同一份输入的粗估值」并排成一行文本。
 *
 * 存在的理由只有一个：让 `estimateTokens` 的偏差可见。`chars / 4` 对中文是系统性
 * 低估，但低估多少只有拿真实 `usage.prompt_tokens` 对照才知道——因此这里既不修
 * 估算公式，也不调整 `BUDGET_GUARD_RATIO`，只把两个数字放在一起给人看。
 *
 * 缺哪一项就少显示哪一项：没有 `usage` 时调用方压根不该调用它，没有估算值时
 * 只显示实际值。
 */
export function formatTokenUsage({
	usage,
	estimatedInputTokens,
}: {
	usage: TokenUsage;
	estimatedInputTokens?: number;
}): string {
	const actual: string[] = [];

	if (usage.promptTokens !== undefined) {
		actual.push(`prompt ${formatTokens(usage.promptTokens)}`);
	}

	if (usage.completionTokens !== undefined) {
		actual.push(`completion ${formatTokens(usage.completionTokens)}`);
	}

	if (usage.totalTokens !== undefined) {
		actual.push(`total ${formatTokens(usage.totalTokens)}`);
	}

	const head = `实际 ${actual.join(' · ')}`;

	if (estimatedInputTokens === undefined || usage.promptTokens === undefined) {
		return head;
	}

	const estimate = `估算 prompt ${formatTokens(estimatedInputTokens)}`;

	if (estimatedInputTokens <= 0) {
		return `${head}（${estimate}）`;
	}

	const ratio = (usage.promptTokens / estimatedInputTokens).toFixed(1);

	return `${head}（${estimate}，实际约为估算的 ${ratio} 倍）`;
}

/**
 * 超预算时的可读提示。
 *
 * 拦在发请求之前：厂商对超长输入的响应五花八门（400、截断、或者干脆把尾部小节丢掉），
 * 用户看到「分析失败：400」无从下手。这里把**估算值、预算、安全线、已裁剪到多少条**
 * 一次说清，并给出两条真正能解决问题的出路。
 */
export function formatOverBudgetMessage(report: BudgetReport): string {
	const injected = `提交记录已按预算裁剪到 ${formatTokens(report.injectedSubmissions)} / ${formatTokens(report.totalSubmissions)} 条`;

	if (report.budget === null) {
		return `本次输入约 ${formatTokens(report.estimatedTokens)} token；${injected}。`;
	}

	return [
		`本次输入约 ${formatTokens(report.estimatedTokens)} token，超出当前模型的注入预算 ${formatTokens(report.budget)}`,
		`（安全线按预算的 ${String(Math.round(BUDGET_GUARD_RATIO * 100))}% 计）；${injected}。`,
		'请到「设置 › AI 配置」调高「上下文预算」档位，或换用上下文窗口更大的模型。',
	].join('');
}

import type { AnalysisResult, FollowUp } from './analysis';

/**
 * 已给建议台账。
 *
 * 教练的义务是**把建议提出来**，不是每轮重复同一件事。问题在于体检是周期性重新生成的：
 * 只要提交记录里还留着同样的薄弱点，模型每一轮都会得出同一个结论，于是同一条建议
 * 被反复端上来——用户既不会因为重复而更信服，也不会因为重复而更愿意执行。
 *
 * 台账把历次体检的建议汇总成一份「提过什么、提了几次、后来做得怎么样」，
 * 注入 prompt 后由模型自己判断该不该重申；本地不做硬性去重，
 * 因为「同一薄弱点在新提交里再次暴露」时重提是合理的，只有模型看得到那个新事实。
 */

export type AdviceLedgerEntry = {
	/** 建议标题（首次给出时的写法） */
	title: string;
	/** 首次给出时的类目；历史记录里的未知类目已降级为 other */
	category: string;
	/** 首次给出的本地日期 */
	firstGivenDate: string;
	/** 最近一次给出的本地日期 */
	lastGivenDate: string;
	/** 被提出过几次（按标题归一化后去重计数） */
	timesGiven: number;
	/** 最近一次跟进状态；从未被任何一轮 followUp 覆盖时为 null */
	lastStatus: FollowUp['status'] | null;
};

/** 注入 prompt 的台账条数上限：更多历史对「别重复」没有增量价值，只会挤占上下文 */
export const ADVICE_LEDGER_LIMIT = 20;

/** 标题归一化：大小写与空白差异不应让同一条建议被算成两条 */
function normalizeTitle(title: string): string {
	return title.trim().replace(/\s+/g, ' ').toLowerCase();
}

function formatLocalDate(value: Date): string {
	const year = value.getFullYear();
	const month = String(value.getMonth() + 1).padStart(2, '0');
	const day = String(value.getDate()).padStart(2, '0');

	return `${year}-${month}-${day}`;
}

export type AdviceHistoryItem = {
	createdAt: Date;
	result: AnalysisResult;
};

/**
 * 汇总历次体检建议。
 *
 * `history` 需按时间**升序**传入：首次/最近日期与跟进状态都依赖顺序，
 * 传反了会让「最近一次状态」变成最早那次。
 *
 * 状态解析按标题匹配 `followUp.suggestionRef`——这是模型自己填的引用，
 * 措辞可能与原标题略有出入，因此归一化后仍匹配不上就留 `null`（视为「未跟进」），
 * 而不是猜一个状态。
 */
export function buildAdviceLedger(
	history: readonly AdviceHistoryItem[],
	limit: number = ADVICE_LEDGER_LIMIT,
): AdviceLedgerEntry[] {
	const entries = new Map<string, AdviceLedgerEntry & { lastGivenAt: number }>();

	for (const { createdAt, result } of history) {
		const date = formatLocalDate(createdAt);
		const time = createdAt.getTime();
		const statusByRef = new Map<string, FollowUp['status']>();

		for (const followUp of result.followUp ?? []) {
			statusByRef.set(normalizeTitle(followUp.suggestionRef), followUp.status);
		}

		for (const suggestion of result.suggestions) {
			const key = normalizeTitle(suggestion.title);

			if (key === '') {
				continue;
			}

			const existing = entries.get(key);

			if (existing === undefined) {
				entries.set(key, {
					title: suggestion.title,
					category: suggestion.category,
					firstGivenDate: date,
					lastGivenDate: date,
					timesGiven: 1,
					lastStatus: statusByRef.get(key) ?? null,
					lastGivenAt: time,
				});
				continue;
			}

			existing.timesGiven += 1;
			existing.lastGivenDate = date;
			existing.lastGivenAt = time;

			const status = statusByRef.get(key);

			if (status !== undefined) {
				existing.lastStatus = status;
			}
		}
	}

	return [...entries.values()]
		.sort((left, right) => right.lastGivenAt - left.lastGivenAt || left.title.localeCompare(right.title))
		.slice(0, Math.max(0, limit))
		.map((entry) => ({
			title: entry.title,
			category: entry.category,
			firstGivenDate: entry.firstGivenDate,
			lastGivenDate: entry.lastGivenDate,
			timesGiven: entry.timesGiven,
			lastStatus: entry.lastStatus,
		}));
}

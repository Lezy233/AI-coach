import type { Problem } from './problem';
import type { ProblemList } from './problem-list';
import type { Submission } from './submission';

/**
 * 题单完成度：把「用户自选题单」与「本机全部提交记录」对账。
 *
 * 纯函数、零 I/O：输入题单与提交数组，输出逐题进度与汇总计数。
 * 匹配键是 `platform + id`——**同名 id 跨平台不得互相计入**
 * （例如洛谷 `P1001` 与 Codeforces 的某道题即使 id 字符串相同也无关）。
 */

export type ListProgressItem = {
	problem: Problem;
	/** 该题被提交的总次数，未做过为 0 */
	attempts: number;
	/** 该题是否存在任意一次 AC 提交 */
	accepted: boolean;
	/** 该题最近一次提交时间，未做过为 null */
	lastSubmitTime: Date | null;
};

export type ListProgress = {
	items: ListProgressItem[];
	/** 已通过的题数 */
	solved: number;
	/** 至少提交过一次的题数 */
	attempted: number;
	/** 题单题目总数（按 platform + id 去重后） */
	total: number;
};

function problemKey(problem: Problem): string {
	return `${problem.platform}\u0000${problem.id}`;
}

export function computeListProgress(
	list: ProblemList,
	submissions: Submission[],
): ListProgress {
	const itemsByKey = new Map<string, ListProgressItem>();

	// 题单一侧先去重，保持题单内的书写顺序；
	// 题单可能有几十道、提交可能有上万条，用 Map 把匹配压到 O(1)
	for (const problem of list.problems) {
		const key = problemKey(problem);

		if (itemsByKey.has(key)) {
			continue;
		}

		itemsByKey.set(key, {
			problem,
			attempts: 0,
			accepted: false,
			lastSubmitTime: null,
		});
	}

	// 提交记录只遍历一次
	for (const submission of submissions) {
		const item = itemsByKey.get(problemKey(submission.problem));

		if (item === undefined) {
			continue;
		}

		item.attempts += 1;

		if (submission.submitStatus === 'AC') {
			item.accepted = true;
		}

		if (
			item.lastSubmitTime === null ||
			submission.submitTime.getTime() > item.lastSubmitTime.getTime()
		) {
			item.lastSubmitTime = submission.submitTime;
		}
	}

	const items = [...itemsByKey.values()];
	let solved = 0;
	let attempted = 0;

	for (const item of items) {
		if (item.accepted) {
			solved += 1;
		}
		if (item.attempts > 0) {
			attempted += 1;
		}
	}

	return { items, solved, attempted, total: items.length };
}

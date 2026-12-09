import type { Submission } from '../domain/submission';

/**
 * 提交记录的「取最近 N 条」窗口。
 *
 * 体检与咨询都要按时间从近到远注入提交记录，区别只在预算与条数上限——
 * 排序规则放在这里一份，避免两边各写一遍后慢慢漂移。
 */

/**
 * 按提交时间从近到远排序；同一时刻按平台与提交编号兜底。
 *
 * 兜底键不是可选的：没有它，同一时刻的两条记录在两次组装里的顺序可能不同，
 * 而预算裁剪恰好停在边界上时，注入的内容会跟着变——指纹却以为输入没变。
 */
export function sortByRecency(submissions: readonly Submission[]): Submission[] {
	return [...submissions].sort((left, right) => (
		right.submitTime.getTime() - left.submitTime.getTime()
		|| left.platform.localeCompare(right.platform)
		|| left.submitId - right.submitId
	));
}

/** 取最近 N 条；`limit` 为 0 或负数时返回空数组 */
export function pickRecentSubmissions(
	submissions: readonly Submission[],
	limit: number,
): Submission[] {
	return sortByRecency(submissions).slice(0, Math.max(0, limit));
}

import type { Platform } from './platform';

export type Problem = {
	platform: Platform;
	id: string;
	name: string;
	difficulty: number | null;
	/**
	 * 平台给出的算法标签，目前只有 Codeforces 提供（`problem.tags`）。
	 *
	 * 其它平台一律是空数组而不是 `undefined`：统计、prompt 与指纹都不必到处判空，
	 * 代价是导入侧对缺字段的旧包做一次归一化（见 `parseProblemRecord`）。
	 */
	tags: string[];
};

/**
 * 题目的稳定标识：`Platform/id`。
 *
 * 三处口径必须一致——知识库检索的候选键、解析层的白名单、界面的去重，
 * 因此只在这里定义一次，不要在调用方各自拼字符串。
 */
export function problemKey(problem: { platform: Platform; id: string }): string {
	return `${problem.platform}/${problem.id}`;
}

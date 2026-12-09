import { fnv1a64 } from '../domain/fnv';
import type { Platform } from '../domain/platform';
import type { Problem } from '../domain/problem';
import type { Submission } from '../domain/submission';

/**
 * 提交记录脱敏。
 *
 * `submitId` 在各家 OJ 上都是**公开可查**的标识：拿到一个洛谷提交编号就能反查是谁、
 * 什么时候交的。把全量提交编号原样发给模型厂商，等于把「你是谁」一并交出去。
 *
 * 因此 prompt 里只出现本地伪 ID：它由 `platform + submitId` 哈希得到，
 * 稳定（同一批数据每次生成同一个伪 ID，新增提交不会让旧伪 ID 漂移）、
 * 不可逆（无法从伪 ID 推回真实编号），但仍能让模型在本次分析内指代同一条提交。
 *
 * 指纹仍然使用真实 `submitId`——指纹不外发，不需要脱敏，也不该因脱敏而失去判别力。
 */

export type PromptSubmission = {
	/** 本地伪 ID，形如 `S1a2b3c4d5e6f`；不是平台上的真实提交编号 */
	pseudonym: string;
	platform: Platform;
	submitTime: string;
	submitStatus: Submission['submitStatus'];
	submitScore: Submission['submitScore'];
	submitContest: Submission['submitContest'];
	problem: Problem;
};

/** 伪 ID 取哈希前 12 位十六进制（48 bit）：上万条提交量级下的碰撞概率可忽略 */
const PSEUDONYM_HEX_LENGTH = 12;

export function submissionPseudonym(submission: Submission): string {
	const key = `${submission.platform}\u0000${submission.submitId}`;

	return `S${fnv1a64(key).slice(0, PSEUDONYM_HEX_LENGTH)}`;
}

/**
 * 把单条提交记录转成 prompt 里的脱敏形态。
 *
 * 单条导出是预算裁剪的前提：`pickWithinBudget` 需要逐条量出 token 占用，
 * 才能在超预算时停在正确的那一条上，而不是先序列化全量再截断。
 */
export function redactSubmission(submission: Submission): PromptSubmission {
	return {
		pseudonym: submissionPseudonym(submission),
		platform: submission.platform,
		submitTime: submission.submitTime.toISOString(),
		submitStatus: submission.submitStatus,
		submitScore: submission.submitScore,
		submitContest: submission.submitContest,
		problem: submission.problem,
	};
}

/**
 * 把提交记录转成 prompt 里的脱敏形态。
 *
 * 除 `submitId` → `pseudonym` 外字段一律保留：题目、判定、分数与比赛名都是教练真正需要的信息，
 * 而它们本身是公开的练习内容，不构成身份线索。
 */
export function redactSubmissions(
	submissions: readonly Submission[],
): PromptSubmission[] {
	return submissions.map(redactSubmission);
}

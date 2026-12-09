import { submissionKey, type Submission, type SubmissionKey } from '../domain/submission';
import { db } from './storage/db';

export type PutSubmissionsResult = {
	/** 库中原本不存在的条数 */
	imported: number;
	/** 命中已有 [platform+submitId] 而被覆盖的条数 */
	overwritten: number;
};

/**
 * 读库归一化。
 *
 * 库里可能留着 `Problem.tags` 出现之前的旧记录：它们没有这个字段，
 * 而统计、prompt 与指纹都按必填数组读它——不归一化会让整个界面白屏，
 * 用户连「清除全部本地数据」都点不到。归一化只补空数组，不改写库里的数据，
 * 旧记录的标签要靠重新同步才会补上。
 */
export function normalizeSubmission(row: Submission): Submission {
	const tags = row.problem.tags;

	if (Array.isArray(tags)) {
		return row;
	}

	return { ...row, problem: { ...row.problem, tags: [] } };
}

/** 读取全部提交记录，并归一化旧记录缺失的字段 */
export async function readSubmissions(): Promise<Submission[]> {
	return (await db.submissions.toArray()).map(normalizeSubmission);
}

/**
 * 按 `[platform+submitId]` 复合主键 upsert 一批提交记录。
 *
 * 扩展导出包导入与整机备份导入共用本函数，保证两条入口的
 * 去重口径、覆盖计数完全一致（同一数值 submitId 在不同平台互不影响）。
 */
export async function putSubmissions(
	batch: Submission[],
): Promise<PutSubmissionsResult> {
	if (batch.length === 0) {
		return { imported: 0, overwritten: 0 };
	}

	const keysBySerializedKey = new Map<string, SubmissionKey>();

	for (const submission of batch) {
		const key = submissionKey(submission);
		keysBySerializedKey.set(JSON.stringify(key), key);
	}

	const keys = [...keysBySerializedKey.values()];
	const existingRows = await db.submissions.bulkGet(keys);
	const overwritten = existingRows.filter((row) => row !== undefined).length;

	await db.submissions.bulkPut(batch);

	return { imported: keys.length - overwritten, overwritten };
}

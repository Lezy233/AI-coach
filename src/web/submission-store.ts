import { submissionKey, type Submission, type SubmissionKey } from '../domain/submission';
import { db } from './storage/db';

export type PutSubmissionsResult = {
	/** 库中原本不存在的条数 */
	imported: number;
	/** 命中已有 [platform+submitId] 而被覆盖的条数 */
	overwritten: number;
};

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

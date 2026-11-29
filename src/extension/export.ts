import type { Submission } from "../domain/submission";
import { serializeBundle, type ExportSource } from "../platforms/bundle";

export function createExportFilename(
	source: ExportSource,
	handle: string,
	exportedAt: Date = new Date(),
): string {
	const timestamp = exportedAt.toISOString().replace(/[:.]/g, "-");

	return `${source}-${handle}-${timestamp}.json`;
}

/**
 * 下载扩展采集到的提交记录。
 *
 * 信封格式由 `platforms/bundle.ts` 定义并被应用侧的导入逻辑反向校验，
 * 因此这里只负责拼文件名与触发下载，不重复实现序列化。
 */
export function downloadSubmissions(
	source: ExportSource,
	handle: string,
	submissions: Submission[],
): void {
	const exportedAt = new Date();
	const blob = new Blob([serializeBundle(source, handle, submissions, exportedAt)], {
		type: "application/json;charset=utf-8",
	});
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");

	anchor.href = url;
	anchor.download = createExportFilename(source, handle, exportedAt);
	anchor.click();
	URL.revokeObjectURL(url);
}

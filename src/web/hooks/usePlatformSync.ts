import { useCallback, useEffect, useRef, useState } from "react";
import type { Submission } from "../../domain/submission";
import {
	fetchPlatformSubmissions,
	knownSubmissions,
	type FetchablePlatform,
} from "../../platforms/fetch";
import {
	isPlatformFetchError,
	type FetchProgress,
} from "../../platforms/fetch-types";

export type SyncStatus = "idle" | "running" | "done" | "error";

export type SyncState = {
	status: SyncStatus;
	message: string;
};

type ImportSubmissions = (
	batch: Submission[],
) => Promise<{ imported: number; overwritten: number }>;

type UsePlatformSyncInput = {
	/** 本地全部提交，用于推导增量游标 */
	subs: readonly Submission[];
	importSubmissions: ImportSubmissions;
};

function idleStates(): Record<FetchablePlatform, SyncState> {
	return {
		Codeforces: { status: "idle", message: "" },
		AtCoder: { status: "idle", message: "" },
	};
}

function describeError(error: unknown): string {
	if (isPlatformFetchError(error)) {
		return error.message;
	}

	return error instanceof Error ? error.message : "未知错误";
}

/**
 * 提交记录的增量同步。
 *
 * 只做三件事：从本地记录推导游标、调用平台抓取、把结果并入本地库。
 * 平台的节奏与分页契约全部下沉到 `platforms/*`，这里不感知。
 */
export function usePlatformSync({ subs, importSubmissions }: UsePlatformSyncInput) {
	const [states, setStates] = useState<Record<FetchablePlatform, SyncState>>(idleStates);
	const controllers = useRef<Partial<Record<FetchablePlatform, AbortController>>>({});

	useEffect(() => {
		const pending = controllers.current;

		return () => {
			for (const controller of Object.values(pending)) {
				controller?.abort();
			}
		};
	}, []);

	const patch = useCallback((platform: FetchablePlatform, next: SyncState) => {
		setStates((current) => ({ ...current, [platform]: next }));
	}, []);

	const abort = useCallback((platform: FetchablePlatform) => {
		controllers.current[platform]?.abort();
	}, []);

	const sync = useCallback(
		async (platform: FetchablePlatform, handle: string) => {
			controllers.current[platform]?.abort();

			const controller = new AbortController();
			controllers.current[platform] = controller;

			const known = knownSubmissions(platform, subs);

			patch(platform, {
				status: "running",
				message:
					known.length === 0
						? "首次同步，正在拉取全部提交记录…"
						: `正在从 ${String(known.length)} 条本地记录之后继续拉取…`,
			});

			try {
				const result = await fetchPlatformSubmissions(platform, handle, {
					known,
					signal: controller.signal,
					onProgress: (progress: FetchProgress) => {
						if (controller.signal.aborted) {
							return;
						}

						patch(platform, {
							status: "running",
							message: `已拉取 ${String(progress.fetched)} 条（第 ${String(progress.page)} 页）…`,
						});
					},
				});

				if (controller.signal.aborted) {
					return;
				}

				const pendingNote =
					result.pendingSkipped > 0
						? ` 另有 ${String(result.pendingSkipped)} 条仍在判题，下次同步会补回。`
						: "";

				if (result.submissions.length === 0) {
					patch(platform, {
						status: "done",
						message: `没有新的提交记录。${pendingNote}`,
					});

					return;
				}

				const { imported, overwritten } = await importSubmissions(result.submissions);

				if (controller.signal.aborted) {
					return;
				}

				patch(platform, {
					status: "done",
					message: `新增 ${String(imported)} 条，覆盖 ${String(overwritten)} 条。${pendingNote}`,
				});
			} catch (error) {
				if (controller.signal.aborted) {
					patch(platform, { status: "idle", message: "同步已取消。" });

					return;
				}

				patch(platform, { status: "error", message: `同步失败：${describeError(error)}` });
			}
		},
		[importSubmissions, patch, subs],
	);

	return { states, sync, abort };
}

/**
 * 「该做体检了」的判定。
 *
 * 静态网页没有后台，周期性触发只能落在「打开页面时判断一次」上，因此这里的
 * 结论**只用于提示**：面板据此显示一句话，永远不会自动调用模型——自动调用会
 * 消耗用户的 API 额度，且打开页面时无法中止。
 *
 * 双判据（任一满足即提示）：
 * 1. 距上次体检新增的提交数达到阈值——训练量攒够了；
 * 2. 距上次体检已过若干天，**且确有新增提交**——时间到了但没练是另一回事，
 *    没有新增时点「生成分析」只会命中指纹去重、提示「输入未变化」。
 *
 * 阈值按个人训练的量级取：每天最多十题、其中有效五六道，一周约三四十题。
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** 新增提交达到这个数就值得重新体检 */
export const ANALYSIS_DUE_MIN_NEW_SUBMISSIONS = 20;

/** 距上次体检超过这个天数（且有新增提交）就提示 */
export const ANALYSIS_DUE_MIN_DAYS = 7;

export type AnalysisDueInput = {
	/** 本机当前提交条数 */
	submissionCount: number;
	/** 上一条体检记录；从未体检时为 null */
	lastAnalysis: { createdAt: Date; submissionCount?: number } | null;
	now: Date;
};

export type AnalysisDue = {
	due: boolean;
	/** 距上次体检新增的提交数；上一条记录没有快照（如导入的历史）时为 null */
	newSubmissions: number | null;
	/** 距上次体检的天数；从未体检时为 null */
	daysSince: number | null;
	/** 界面文案；不需要提示时为空串 */
	reason: string;
};

export function evaluateAnalysisDue({
	submissionCount,
	lastAnalysis,
	now,
}: AnalysisDueInput): AnalysisDue {
	if (submissionCount <= 0) {
		return { due: false, newSubmissions: null, daysSince: null, reason: '' };
	}

	if (lastAnalysis === null) {
		return {
			due: true,
			newSubmissions: submissionCount,
			daysSince: null,
			reason: `还没有做过体检，本机已有 ${submissionCount} 条提交记录。`,
		};
	}

	const daysSince = Math.floor(
		(now.getTime() - lastAnalysis.createdAt.getTime()) / DAY_MS,
	);
	const newSubmissions = lastAnalysis.submissionCount === undefined
		? null
		: Math.max(0, submissionCount - lastAnalysis.submissionCount);

	if (newSubmissions !== null && newSubmissions >= ANALYSIS_DUE_MIN_NEW_SUBMISSIONS) {
		return {
			due: true,
			newSubmissions,
			daysSince,
			reason: `距上次体检新增 ${newSubmissions} 条提交记录。`,
		};
	}

	if (daysSince >= ANALYSIS_DUE_MIN_DAYS && (newSubmissions === null || newSubmissions > 0)) {
		const suffix = newSubmissions === null ? '' : `，新增 ${newSubmissions} 条提交记录`;

		return {
			due: true,
			newSubmissions,
			daysSince,
			reason: `距上次体检已 ${daysSince} 天${suffix}。`,
		};
	}

	return { due: false, newSubmissions, daysSince, reason: '' };
}

// ---------------------------------------------------------------------------
// 「稍后提醒」的关闭状态
// ---------------------------------------------------------------------------

const DISMISSED_KEY = 'ai-coach:analysis-due-dismissed';

export type AnalysisDueDismissal = {
	/** 关闭时的提交条数：提交数继续增长就重新提示 */
	submissionCount: number;
	dismissedAt: Date;
};

/**
 * 关闭状态在两种情况下失效：提交数继续增长（说明又练了一轮），或超过
 * `ANALYSIS_DUE_MIN_DAYS`（避免永久静音）。因此「稍后提醒」是「这周别再提」，
 * 不是「以后都别提」。
 */
export function isAnalysisDueDismissed(
	dismissal: AnalysisDueDismissal | null,
	submissionCount: number,
	now: Date,
): boolean {
	if (dismissal === null) {
		return false;
	}

	if (submissionCount > dismissal.submissionCount) {
		return false;
	}

	return now.getTime() - dismissal.dismissedAt.getTime() < ANALYSIS_DUE_MIN_DAYS * DAY_MS;
}

export function readAnalysisDueDismissal(): AnalysisDueDismissal | null {
	try {
		const raw = globalThis.localStorage?.getItem(DISMISSED_KEY);

		if (raw === null || raw === undefined) {
			return null;
		}

		const parsed = JSON.parse(raw) as Record<string, unknown>;
		const { submissionCount, dismissedAt } = parsed;

		if (
			typeof submissionCount !== 'number' || !Number.isFinite(submissionCount) ||
			typeof dismissedAt !== 'string' || Number.isNaN(Date.parse(dismissedAt))
		) {
			return null;
		}

		return { submissionCount, dismissedAt: new Date(dismissedAt) };
	} catch {
		// 隐私模式下 localStorage 可能不可用，或存的是旧形状：按未关闭处理
		return null;
	}
}

export function writeAnalysisDueDismissal(
	submissionCount: number,
	now: Date = new Date(),
): void {
	try {
		globalThis.localStorage?.setItem(
			DISMISSED_KEY,
			JSON.stringify({ submissionCount, dismissedAt: now.toISOString() }),
		);
	} catch {
		// 写不进去不影响功能：本次会话内的 state 仍然生效
	}
}

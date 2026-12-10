import type { Platform } from './platform';
import type { Submission } from './submission';

/**
 * 一次提交与比赛的关系。
 *
 * 「是不是比赛提交」在各家 OJ 上是完全不同的问题，只有两类平台能给出可靠答案：
 *
 * - **洛谷**：`record/list` 的 `contest` 非空即 `{ id, startTime, endTime, name }`。
 *   非空只说明「这条提交挂在某场比赛下」——赛后在比赛页补交同样带这个字段，
 *   因此还要用 `endTime` 把赛内与赛后补题分开。
 * - **Codeforces / CFGym**：`author.participantType` 直接区分
 *   `CONTESTANT` / `VIRTUAL` / `OUT_OF_COMPETITION` / `PRACTICE`，
 *   这是四个平台里唯一能识别 VP 的信号。
 *
 * 其余平台一律 `unknown`：**AtCoder 的 `contest_id`、QOJ 题目链接里的
 * `/contest/{cid}/problem/{pid}` 都只是「题目属于哪场比赛」，不是「这次提交是参赛提交」**。
 * 把它们当成比赛提交会把几乎所有练习提交都算成打比赛，比不统计更糟。
 */
export type ContestParticipation =
	/** 赛内正式提交 */
	| 'contest'
	/** 虚拟参赛（VP），目前只有 Codeforces 提供 */
	| 'virtual'
	/** 打星 / 场外同步参赛 */
	| 'out-of-competition'
	/** 明确可判定为非赛内：赛后补题或普通练习 */
	| 'practice'
	/** 平台不提供可判定的信号；「未知」不等于「没打比赛」 */
	| 'unknown';

/** 赛内提交的三种形态：它们都算「打了比赛」，只是形式不同 */
export const IN_CONTEST_PARTICIPATIONS: ReadonlySet<ContestParticipation> = new Set<ContestParticipation>([
	'contest',
	'virtual',
	'out-of-competition',
]);

/** 提供可靠比赛信号的平台；不在此集合里的平台一律 unknown */
export const CONTEST_AWARE_PLATFORMS: ReadonlySet<Platform> = new Set<Platform>([
	'Luogu',
	'Codeforces',
	'CFGym',
]);

const CODEFORCES_PARTICIPANT_TYPES: Readonly<Record<string, ContestParticipation>> = {
	CONTESTANT: 'contest',
	VIRTUAL: 'virtual',
	OUT_OF_COMPETITION: 'out-of-competition',
	PRACTICE: 'practice',
};

function isCodeforces(platform: Platform): boolean {
	return platform === 'Codeforces' || platform === 'CFGym';
}

function readNumber(record: Record<string, unknown>, key: string): number | null {
	const value = record[key];

	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readString(record: Record<string, unknown>, key: string): string | null {
	const value = record[key];

	return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * 判定这次提交与比赛的关系。
 *
 * 洛谷的 `endTime` 判定是**启发式**：提交时间晚于比赛结束时间即视为赛后补题。
 * 依据是洛谷不提供参赛类型字段，而「挂着比赛 id 但晚于结束时间」的提交在语义上
 * 就是补题——它既没有赛时压力，也不计入比赛成绩。
 */
export function readContestParticipation(submission: Submission): ContestParticipation {
	const { platform, submitContest } = submission;

	if (!CONTEST_AWARE_PLATFORMS.has(platform)) {
		return 'unknown';
	}

	if (isCodeforces(platform)) {
		if (submitContest === null) {
			return 'unknown';
		}

		const participantType = readString(submitContest, 'participantType');

		if (participantType === null) {
			return 'unknown';
		}

		return CODEFORCES_PARTICIPANT_TYPES[participantType] ?? 'unknown';
	}

	// 洛谷：contest 为 null 即普通练习提交
	if (submitContest === null) {
		return 'practice';
	}

	const endTime = readNumber(submitContest, 'endTime');

	if (endTime !== null && submission.submitTime.getTime() > endTime * 1000) {
		return 'practice';
	}

	return 'contest';
}

/**
 * 比赛标识，用于把同一场比赛的多次提交归并成一场。
 *
 * 只对可判定平台返回；无法判定时返回 `null`，调用方不得把它当成「没有比赛」。
 */
export function readContestKey(submission: Submission): string | null {
	const { platform, submitContest } = submission;

	if (submitContest === null || !CONTEST_AWARE_PLATFORMS.has(platform)) {
		return null;
	}

	const id = isCodeforces(platform)
		? readNumber(submitContest, 'contestId')
		: readNumber(submitContest, 'id');

	return id === null ? null : `${platform}:${String(id)}`;
}

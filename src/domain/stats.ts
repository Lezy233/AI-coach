import type { Verdict, Submission } from './submission';
import type { Platform } from './platform';

function isValidDateString(value: unknown): value is string {
	if (typeof value !== "string") {
		return false;
	}

	const iso8601Date = /^\d{4}-\d{2}-\d{2}$/;
	return iso8601Date.test(value) && !Number.isNaN(Date.parse(value));
}

function formatLocalDate(value: Date): string {
	const year = value.getFullYear();
	const month = String(value.getMonth() + 1).padStart(2, '0');
	const day = String(value.getDate()).padStart(2, '0');

	return `${year}-${month}-${day}`;
}

/**
 * 用户已通过题目的难度分布（按题目去重）。
 *
 * 按平台分开，是因为难度口径不同：洛谷是 1–8 的档位，Codeforces 的 difficulty
 * 是 rating。混在一起算「中位」会得到没有意义的数字。
 */
export type DifficultyDistribution = {
	platform: Platform;
	/** 难度 → 至少 AC 过一次的去重题目数；键为难度值，按数值升序 */
	byDifficulty: Record<string, number>;
};

/**
 * 用户已通过题目的标签分布（按题目去重）。
 *
 * 目前只有 Codeforces 提供平台标签，因此其它平台不会出现在结果里——
 * 没有标签的平台不是「标签数为 0」，而是根本不参与这项统计。
 */
export type TagDistribution = {
	platform: Platform;
	/** 标签 → 至少 AC 过一次的去重题目数；按次数降序，同次数按标签字典序 */
	byTag: Record<string, number>;
};

export type SubmissionStats = {
	total: number; 											// 总提交数
	accepted: number; 									// 通过的提交数
	acceptedRate: number; 							// 通过率
	byVerdict: Record<Verdict, number>; // 各判定次数
	byDay: Record<string, number>;   		// 按本地日期统计的提交数(2001-01-11: 5)
	acceptedByDifficulty: DifficultyDistribution[]; // 已通过题目的难度分布（分平台）
	acceptedByTag: TagDistribution[]; // 已通过题目的标签分布（分平台）
};

export function computeStats(submissions: Submission[]): SubmissionStats {
	const total = submissions.length;
	const accepted = submissions.filter((s) => s.submitStatus === "AC").length;
	const acceptedRate = total === 0 ? 0 : accepted / total;

	const byVerdict: Record<Verdict, number> = {
		CE: 0,
		OLE: 0,
		MLE: 0,
		TLE: 0,
		WA: 0,
		RE: 0,
		UKE: 0,
		AC: 0,
		NAC: 0,
	};

	for (const submission of submissions) {
		byVerdict[submission.submitStatus]++;
	}

	const byDay: Record<string, number> = {};
	for (const submission of submissions) {
		const dateStr = formatLocalDate(submission.submitTime);

		if (!isValidDateString(dateStr)) {
			throw new Error(`Invalid date string: ${dateStr}`);
		}
		if (!byDay[dateStr]) {
			byDay[dateStr] = 0;
		}
		byDay[dateStr]++;
	}

	// 同一道题的多次 AC 只算一次；难度为 null（QOJ 列表页没有难度）的题不进入分布
	const passedProblems = new Map<string, { platform: Platform; difficulty: number }>();

	for (const submission of submissions) {
		if (submission.submitStatus !== 'AC') {
			continue;
		}

		const { platform, id, difficulty } = submission.problem;

		if (difficulty === null) {
			continue;
		}

		passedProblems.set(`${platform}\u0000${id}`, { platform, difficulty });
	}

	const levelCounts = new Map<Platform, Map<number, number>>();

	for (const { platform, difficulty } of passedProblems.values()) {
		const counts = levelCounts.get(platform) ?? new Map<number, number>();

		counts.set(difficulty, (counts.get(difficulty) ?? 0) + 1);
		levelCounts.set(platform, counts);
	}

	const acceptedByDifficulty: DifficultyDistribution[] = [...levelCounts.entries()]
		.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
		.map(([platform, counts]) => ({
			platform,
			byDifficulty: Object.fromEntries(
				[...counts.entries()]
					.sort((left, right) => left[0] - right[0])
					.map(([level, count]) => [String(level), count]),
			),
		}));

	// 标签与难度无关：难度缺失的题（如未定级题）照样有标签，因此单独去重一遍
	const passedTags = new Map<string, { platform: Platform; tags: readonly string[] }>();

	for (const submission of submissions) {
		if (submission.submitStatus !== 'AC') {
			continue;
		}

		const { platform, id, tags } = submission.problem;

		if (tags.length === 0) {
			continue;
		}

		passedTags.set(`${platform}\u0000${id}`, { platform, tags });
	}

	const tagCounts = new Map<Platform, Map<string, number>>();

	for (const { platform, tags } of passedTags.values()) {
		const counts = tagCounts.get(platform) ?? new Map<string, number>();

		// 同一道题里重复出现的标签只算一次
		for (const tag of new Set(tags)) {
			counts.set(tag, (counts.get(tag) ?? 0) + 1);
		}

		tagCounts.set(platform, counts);
	}

	const acceptedByTag: TagDistribution[] = [...tagCounts.entries()]
		.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
		.map(([platform, counts]) => ({
			platform,
			byTag: Object.fromEntries(
				[...counts.entries()]
					.sort((left, right) => (right[1] - left[1]) || (left[0] < right[0] ? -1 : 1))
					.map(([tag, count]) => [tag, count]),
			),
		}));

	return {
		total,
		accepted,
		acceptedRate,
		byVerdict,
		byDay,
		acceptedByDifficulty,
		acceptedByTag,
	};
}
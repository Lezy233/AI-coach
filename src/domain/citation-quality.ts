import type { AnalysisRejection, AnalysisResult } from './analysis';
import type { ConsultRejection, ConsultResult } from './consult';

/**
 * 引用质量：把「被白名单剔除的引用」聚合成本项目唯一一个可直接对账的模型质量指标。
 *
 * 口径必须说清，否则这个数字很容易被讲成它没有的含义：
 *
 * - 它只统计**引用**（推荐题目 + 咨询里引用的知识库条目），不评价建议是否合适、
 *   总结是否正确——白名单只管「这个东西是不是真的存在」，不管「该不该推荐它」。
 * - 分母是「模型给出的引用条数」（被接受的 + 被剔除的），不是「同一条记录」。
 *   同一条记录里同一道题被引用两次，算两条引用。
 * - 分母为 0 时返回 `null` 而不是 0：一次没有引用的分析不是「零幻觉」，
 *   把它算成 0% 会让平均值被大量无引用记录稀释。
 *
 * 纯函数：输入是几条记录的计数，不读库、不依赖时间。
 */

/** 旧记录没有落模型字段时的分组标签 */
export const UNKNOWN_MODEL_LABEL = '未知模型';

/** 一条记录贡献的原始计数 */
export type CitationSample = {
	/** 生成这条记录的模型 id；旧记录没有则为 null */
	model: string | null;
	/** 总引用数 = 被接受的引用 + 被剔除的引用 */
	total: number;
	/** 被白名单剔除的引用数 */
	rejected: number;
};

export type CitationQualityStat = {
	/** 总引用数 */
	total: number;
	/** 被白名单剔除的引用数 */
	rejected: number;
	/** 引用幻觉率 = 剔除 / 总引用；总引用为 0 时为 null */
	rate: number | null;
};

/** 按模型分组的一项 */
export type ModelCitationQuality = CitationQualityStat & {
	/** 模型 id；旧记录为 null */
	model: string | null;
};

export type CitationQualitySummary = {
	overall: CitationQualityStat;
	byModel: ModelCitationQuality[];
};

function statOf(total: number, rejected: number): CitationQualityStat {
	return {
		total,
		rejected,
		rate: total === 0 ? null : rejected / total,
	};
}

/** 体检记录的引用计数：被接受的是各条建议下的 relatedProblems，被剔除的是 rejected */
export function countAnalysisCitations(
	result: AnalysisResult,
	rejected: readonly AnalysisRejection[] | undefined = [],
): { total: number; rejected: number } {
	const kept = result.suggestions.reduce(
		(sum, suggestion) => sum + suggestion.relatedProblems.length,
		0,
	);
	const rejectedCount = rejected?.length ?? 0;

	return { total: kept + rejectedCount, rejected: rejectedCount };
}

/**
 * 咨询记录的引用计数：被接受的是 problems 与 kbRefs，被剔除的是 rejected。
 *
 * `gaps` 不计入——它声明的是「知识库没覆盖什么」，不是一次引用。
 */
export function countConsultCitations(
	result: ConsultResult,
	rejected: readonly ConsultRejection[] = [],
): { total: number; rejected: number } {
	const kept = result.problems.length + result.kbRefs.length;

	return { total: kept + rejected.length, rejected: rejected.length };
}

/** 体检记录 → 采样（`rejected` 在老记录与备份导入的记录里可能缺失） */
export function analysisCitationSample(entry: {
	model?: string | null;
	result: AnalysisResult;
	rejected?: readonly AnalysisRejection[];
}): CitationSample {
	const { total, rejected } = countAnalysisCitations(entry.result, entry.rejected);

	return { model: entry.model ?? null, total, rejected };
}

/** 咨询记录 → 采样 */
export function consultCitationSample(entry: {
	model?: string | null;
	result: ConsultResult;
	rejected?: readonly ConsultRejection[];
}): CitationSample {
	const { total, rejected } = countConsultCitations(entry.result, entry.rejected);

	return { model: entry.model ?? null, total, rejected };
}

function compareModels(left: CitationSample, right: CitationSample): number {
	// 引用多的排前面；同数量时按标签排序，保证同一份数据每次渲染顺序一致
	if (right.total !== left.total) {
		return right.total - left.total;
	}

	return labelOf(left.model).localeCompare(labelOf(right.model), 'zh-CN');
}

function labelOf(model: string | null): string {
	return model ?? UNKNOWN_MODEL_LABEL;
}

/**
 * 汇总若干条记录：总体口径 + 按模型分组的同口径统计。
 *
 * 空输入返回 `{ overall: { total: 0, rejected: 0, rate: null }, byModel: [] }`——
 * 没有记录时「没有结论」比「0% 幻觉率」诚实。
 */
export function summarizeCitationQuality(
	samples: readonly CitationSample[],
): CitationQualitySummary {
	let total = 0;
	let rejected = 0;
	const groups = new Map<string, { model: string | null; total: number; rejected: number }>();

	for (const sample of samples) {
		total += sample.total;
		rejected += sample.rejected;

		const key = labelOf(sample.model);
		const group = groups.get(key) ?? { model: sample.model, total: 0, rejected: 0 };

		group.total += sample.total;
		group.rejected += sample.rejected;
		groups.set(key, group);
	}

	const byModel = [...groups.values()]
		.sort(compareModels)
		.map((group) => ({ model: group.model, ...statOf(group.total, group.rejected) }));

	return { overall: statOf(total, rejected), byModel };
}

/** 展示用的百分比；`rate` 为 null 时说明「没有引用」，不写 0% */
export function formatCitationRate(stat: CitationQualityStat): string {
	if (stat.rate === null) {
		return '暂无引用';
	}

	return `${(stat.rate * 100).toFixed(1)}%`;
}

/** 模型分组的展示名：null 归入「未知模型」 */
export function citationModelLabel(model: string | null): string {
	return labelOf(model);
}

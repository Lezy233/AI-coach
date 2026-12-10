import type { Platform } from './platform';
import type { Problem } from './problem';

/**
 * 建议类目。
 *
 * 刻意**没有**「重做旧题」：新做的题会自然覆盖旧知识点，而重做旧题既消耗新鲜感，
 * 也无法暴露新的薄弱点——这条建议在实践中只会变成「为了凑一条建议而给」。
 * 历史记录里残留的该取值经 `isCatalog` 会降级为 `other`，因此删除它不需要清库。
 */
export const CATALOGS = [
	"巩固旧知识点",
	"接触新知识点",
	"提高难度",
	"同水平变体",
	"other",
] as const;

export type Catalog = (typeof CATALOGS)[number];

const catalogSet: ReadonlySet<string> = new Set(CATALOGS);

export function isCatalog(value: unknown): value is Catalog {
	return typeof value === "string" && catalogSet.has(value);
}

/**
 * 建议里引用的题目。
 *
 * `name` / `difficulty` / `source` **一律由本地候选集回填**，模型只能给
 * `platform` / `id` / `reason`：知识库题单的逐题清单刻意不注入题目名与难度
 * （见 `prompt.ts` 的 `buildKnowledgeBaseSection`），模型在这两项上只能编。
 * 落库形态与模型输出形态因此不同，解析层分成两条路径（见 `analysis/parse.ts`）。
 */
export type AnalysisProblemRef = {
	platform: Platform;
	id: string;
	/** 题目名，由候选集回填 */
	name: string;
	/** 难度，由候选集回填；平台没有难度数据时为 null */
	difficulty: number | null;
	/** 来源：知识库题单 id，或 `submission`（用户提交记录里的题） */
	source: string;
	/** 为什么把这道题放进这条建议（模型给出） */
	reason: string;
};

export type Suggestion = {
	category: Catalog;          // 建议类型
	title: string;              // 一句话建议（列表渲染的主行）
	detail?: string;            // 展开说明，可空
	relatedProblems: AnalysisProblemRef[]; // 关联题目，可为空
	basis: string;              // 依据：引用了哪些统计数字/提交记录
};

export type FollowUp = {
	suggestionRef: string; // 对照的上轮建议 (title/id)
	status: "not-done" | "in-progress" | "done";
	comments: string;
};

/**
 * 体检输出。
 *
 * 刻意**没有**「掌握情况」这类自由文本字段：按个人训练的量级（每周三四十题、
 * 两三个知识点），统计上根本不显著，一段模型自述既不可对账也没有消费方。
 * 体检的价值在 followUp 闭环与建议本身，字段越少，模型跑偏的余地越小。
 */
export type AnalysisResult = {
	summary: string;
	suggestions: Suggestion[];
	followUp?: FollowUp[];
};

/**
 * 本次体检允许模型引用的题目。
 *
 * 候选集 = 被展开的知识库题单题目 ∪ 提交记录里的题目。后者主要用于「巩固旧知识点」
 * 指向用户做错过的题——它们本来就带着真实题号与题目名注入 prompt，引用它们不算编造。
 * 解析层只做「在不在集合内」的判定与字段回填。
 */
export type AnalysisCandidate = {
	problem: Problem;
	source: string;
	sourceKind: 'kb-pack' | 'submission';
};

/** 被白名单剔除的题目：保留标识与原因，供界面提示与事后排查幻觉率 */
export type AnalysisRejection = {
	/** `Platform/id` */
	key: string;
	reason: string;
};

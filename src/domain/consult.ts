import type { Platform } from './platform';
import type { Problem } from './problem';

/**
 * 咨询模式（用户随时提问）的输出形态。
 *
 * 与体检（`AnalysisResult`）的分工：体检的输出给程序消费——刚性 schema、落库、
 * 被下一轮 followUp 引用；咨询的输出给人读，因此 `reply` 是自由文本，
 * 其余三个字段是「可被程序校验的事实性附件」：
 *
 * - `problems`：推荐题目。**题号必须落在本次注入的候选集合内**，由解析层强校验，
 *   不合格的整条剔除并记入 `ConsultRejection`——模型编题号是本模式最主要的失败模式。
 * - `kbRefs`：引用的知识库条目。id 必须真实存在，同样强校验。
 * - `gaps`：知识库没有覆盖、但回答这个问题需要用到的知识点。它把「模型答不上来」
 *   变成可行动的扩容清单，是知识库长期演进的输入。
 *
 * 题目名与难度**不由模型提供**：prompt 里刻意不注入它们（避免被当成用户做题历史），
 * 因此这两项与 `source` 一律由本地候选集回填，模型只能给 `platform` / `id` / `reason`。
 */

export type ConsultProblemRef = {
	platform: Platform;
	id: string;
	/** 本地回填的题目名；候选集里没有时为 null */
	name: string | null;
	/** 本地回填的难度；平台没有难度数据时为 null */
	difficulty: number | null;
	/** 本地回填的来源条目 id（知识库题单包 id 或本地题单 id） */
	source: string | null;
	/** 为什么推荐这道题（模型给出） */
	reason: string;
};

export type ConsultKbRef = {
	/** 知识库条目 id（`tip-*` / `pack-*`） */
	id: string;
	/** 条目类型，由本地判定而非模型声明 */
	kind: 'tip' | 'pack';
	/** 引用它做什么（模型给出） */
	note: string;
};

export type ConsultGap = {
	/** 知识库未覆盖的知识点 */
	topic: string;
	/** 为什么需要它 / 用户在问什么 */
	reason: string;
};

export type ConsultResult = {
	/**
	 * 自由文本回复。
	 *
	 * **必须是模型输出 JSON 的第一个键**：将来若要升级为流式，
	 * 只需扫描 `"reply":"` 之后的前缀做增量解码，其余字段等流结束后整体解析。
	 */
	reply: string;
	problems: ConsultProblemRef[];
	kbRefs: ConsultKbRef[];
	gaps: ConsultGap[];
};

/** 被白名单剔除的条目：保留原始标识与原因，供界面提示与事后排查幻觉率 */
export type ConsultRejection = {
	kind: 'problem' | 'kbRef';
	/** 被剔除的标识：题目为 `Platform/id`，知识库条目为 id */
	key: string;
	reason: string;
};

/**
 * 本次咨询允许模型推荐的题目。
 *
 * 候选集由组装层给出（展开的知识库题单 + 本地题单里尚未通过的题），
 * 解析层只做「在不在集合内」的判定与字段回填，不关心候选从哪来。
 */
export type ConsultCandidate = {
	problem: Problem;
	/** 来源条目 id：知识库题单包 id，或本地题单 id */
	source: string;
	sourceKind: 'kb-pack' | 'list';
};

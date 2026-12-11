import Dexie, { type Table } from 'dexie';
import type { TokenUsage } from '../../analysis/client';
import type { AnalysisRejection, AnalysisResult } from '../../domain/analysis';
import type { ConsultRejection, ConsultResult } from '../../domain/consult';
import type { AccountPlatform, PlatformAccount } from '../../platforms/account';
import type { ProblemList } from '../../domain/problem-list';
import type { UserProfile } from '../../domain/profile';
import type { Submission, SubmissionKey } from '../../domain/submission';

/*
 * 关于本文件的版本升级判据：`this.version(n)` 只在**索引**（`stores()` 里声明的键路径）
 * 变化时才必须写——Dexie 靠它重建索引。给记录新增**不参与索引的可选字段**不需要升版本，
 * 旧记录读出来少几个字段即可（形状变化靠读路径兜住，见 `submission-store.ts` 的归一化）。
 * 下面 `usage` / `estimatedInputTokens` / `model` 三个字段都属于这一类：不加 version、
 * 不清表，老记录照常可读，界面只在字段存在时才展示对应信息。
 */

export type AnalysisLogEntry = {
	id?: number;
	createdAt: Date;
	result: AnalysisResult;
	inputSummary: string;
	/** 生成这条结果时的输入指纹（提交快照 + 模型配置），用于跳过重复分析 */
	inputHash: string;
	/**
	 * 生成这条结果时库里的提交条数，用于「该做体检了」的判定。
	 *
	 * 可选：备份包只带结果正文、不带这个快照，导入的记录没有它——
	 * 触发判定会退化为只按天数，不做迁移也不清库。
	 */
	submissionCount?: number;
	/** 被白名单剔除的编造题号，界面据此提示 */
	rejected?: AnalysisRejection[];
	/**
	 * 服务商回报的真实 token 用量。
	 *
	 * 可选：服务商没返回 `usage` 时没有这一项（见 `analysis/client.ts` 的 `readUsage`），
	 * 老记录与备份导入的记录同样没有。界面据此决定是否显示校准信息。
	 */
	usage?: TokenUsage;
	/**
	 * 生成这条结果时对**同一份请求输入**做的粗估（`estimateTokens`，与 `usage.promptTokens`
	 * 同口径）。存档只是为了让界面把「估算 vs 实际」并排显示，不参与任何判定。
	 */
	estimatedInputTokens?: number;
	/** 生成这条结果时使用的模型 id，用于按模型聚合引用质量；老记录没有，归入「未知模型」 */
	model?: string;
};

/**
 * 咨询记录：一问一答落一条。
 *
 * 与 `analysisLog` 的区别：咨询**不做指纹去重**——同一个问题再问一次是用户的权利，
 * 追问与措辞调整都会改变答案，缓存反而会给出过期回复。需要的是「刷新不丢、
 * 能接着追问、能回看上次问了什么」，这靠 `sessionId` 分组即可。
 */
export type ConsultLogEntry = {
	id?: number;
	createdAt: Date;
	/** 会话 id：同一次咨询主题下的多轮追问共享同一个 id */
	sessionId: string;
	question: string;
	result: ConsultResult;
	/** 被白名单剔除的题目与知识库引用，界面据此提示 */
	rejected: ConsultRejection[];
	/** 本次注入规模摘要 */
	inputSummary: string;
	/** 服务商回报的真实 token 用量；未返回或老记录时缺省，界面据此决定是否展示 */
	usage?: TokenUsage;
	/** 本次请求输入的粗估（`estimateTokens` 口径），只为把估算与实际并排显示 */
	estimatedInputTokens?: number;
	/** 生成这条回答时使用的模型 id，用于按模型聚合引用质量；老记录归入「未知模型」 */
	model?: string;
};

/** profile 是单例表：固定主键，避免同一个浏览器里出现多份画像 */
export const PROFILE_RECORD_ID = 'local';

export type UserProfileRecord = UserProfile & { id: typeof PROFILE_RECORD_ID };

class AppDatabase extends Dexie {
	submissions!: Table<Submission, SubmissionKey>;
	analysisLog!: Table<AnalysisLogEntry, number>;
	platformAccounts!: Table<PlatformAccount, AccountPlatform>;
	profile!: Table<UserProfileRecord, string>;
	problemLists!: Table<ProblemList, string>;
	consultLog!: Table<ConsultLogEntry, number>;

	constructor() { // 投入生产环境前每次修改无须考虑兼容性，直接弃库
		super('AppDatabase');
		this.version(1).stores({
			submissions: '[platform+submitId]',
			analysisLog: '++id, createdAt',
		});
		// v2：新增平台账号绑定。账号不是秘密，独立成表，
		// 避免被「清除 AI 配置」一并删除，也免得每次读设置都要解密
		this.version(2).stores({
			submissions: '[platform+submitId]',
			analysisLog: '++id, createdAt',
			platformAccounts: 'platform',
		});
		// v3：新增用户画像与本地题单，供「用户级数据备份」读写。
		// 只新增表、不改动既有表的键路径，因此旧数据会被完整保留
		this.version(3).stores({
			submissions: '[platform+submitId]',
			analysisLog: '++id, createdAt',
			platformAccounts: 'platform',
			profile: 'id',
			problemLists: 'id',
		});
		// v4：新增咨询记录（体检 + 咨询双模式）。同样只新增表
		this.version(4).stores({
			submissions: '[platform+submitId]',
			analysisLog: '++id, createdAt',
			platformAccounts: 'platform',
			profile: 'id',
			problemLists: 'id',
			consultLog: '++id, createdAt, sessionId',
		});
		// v5：画像从三段自由文本改为结构化字段（level / focus / shortTermGoal /
		// longTermGoal / weeklyProblems）。旧记录的形状已经无法渲染——缺字段会让
		// prompt 组装直接抛错——而本项目不提供旧数据迁移，因此升级时清空这张表。
		// 只清画像：提交、分析、咨询与题单的形状都没变，必须完整保留
		this.version(5)
			.stores({
				submissions: '[platform+submitId]',
				analysisLog: '++id, createdAt',
				platformAccounts: 'platform',
				profile: 'id',
				problemLists: 'id',
				consultLog: '++id, createdAt, sessionId',
			})
			.upgrade(async (tx) => {
				await tx.table('profile').clear();
			});
		// v6：体检结果的 relatedProblems 由裸题目改为带 source / reason 的引用。
		// 旧记录渲染时会读不到这两个字段（来源显示成 undefined），因此同样清空这张表。
		// 咨询记录的形状没变，提交与题单更是与本表无关，必须完整保留
		this.version(6)
			.stores({
				submissions: '[platform+submitId]',
				analysisLog: '++id, createdAt',
				platformAccounts: 'platform',
				profile: 'id',
				problemLists: 'id',
				consultLog: '++id, createdAt, sessionId',
			})
			.upgrade(async (tx) => {
				await tx.table('analysisLog').clear();
			});
		// v7：画像新增结构化训练目标 `goal`。缺字段时 prompt 会渲染出 `undefined`，
		// 备份包也会因收窄失败而整包拒绝，因此升级时清空画像——与 v5 同一理由。
		// 「重做旧题」类目的删除不影响任何表：历史记录经 isCatalog 会自动降级为 other
		this.version(7)
			.stores({
				submissions: '[platform+submitId]',
				analysisLog: '++id, createdAt',
				platformAccounts: 'platform',
				profile: 'id',
				problemLists: 'id',
				consultLog: '++id, createdAt, sessionId',
			})
			.upgrade(async (tx) => {
				await tx.table('profile').clear();
			});
	}
}

export const db = new AppDatabase();
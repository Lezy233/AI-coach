import Dexie, { type Table } from 'dexie';
import type { AnalysisResult } from '../../domain/analysis';
import type { AccountPlatform, PlatformAccount } from '../../platforms/account';
import type { ProblemList } from '../../domain/problem-list';
import type { UserProfile } from '../../domain/profile';
import type { Submission, SubmissionKey } from '../../domain/submission';

export type AnalysisLogEntry = {
	id?: number;
	createdAt: Date;
	result: AnalysisResult;
	inputSummary: string;
	/** 生成这条结果时的输入指纹（提交快照 + 模型配置），用于跳过重复分析 */
	inputHash: string;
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
	}
}

export const db = new AppDatabase();
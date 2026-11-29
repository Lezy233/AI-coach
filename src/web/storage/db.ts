import Dexie, { type Table } from 'dexie';
import type { AnalysisResult } from '../../domain/analysis';
import type { AccountPlatform, PlatformAccount } from '../../platforms/account';
import type { Submission, SubmissionKey } from '../../domain/submission';

export type AnalysisLogEntry = {
	id?: number;
	createdAt: Date;
	result: AnalysisResult;
	inputSummary: string;
	/** 生成这条结果时的输入指纹（提交快照 + 模型配置），用于跳过重复分析 */
	inputHash: string;
};

class AppDatabase extends Dexie {
	submissions!: Table<Submission, SubmissionKey>;
	analysisLog!: Table<AnalysisLogEntry, number>;
	platformAccounts!: Table<PlatformAccount, AccountPlatform>;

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
	}
}

export const db = new AppDatabase();
import type { AnalysisResult } from '../domain/analysis';
import type { ConsultResult } from '../domain/consult';
import type { Submission, SubmissionKey } from '../domain/submission';
import { putSubmissions } from './submission-store';
import { db } from './storage/db';

/**
 * 示例数据：让「没有训练记录」的用户先看到体检与咨询产出长什么样。
 *
 * 三条约束：
 * 1. **题目全部取自内置知识库题单**，题号与题目名都是真实存在的——示例数据一旦
 *    出现编造的题号，用户会以为模型本来就会编题号。
 * 2. **可精确移除**。提交记录用固定的高位 `submitId`（9e9 以上，远离各平台真实编号），
 *    分析历史用 `demo:` 前缀的 `inputHash`，咨询记录用固定 `sessionId`。
 *    移除时按这些标记精确删除，不动用户自己的任何数据。
 * 3. **不写画像**。画像是用户的自我描述，示例数据不该替用户填。
 */

/** 分析历史的标记：`inputHash` 带此前缀的记录属于示例数据 */
export const DEMO_ANALYSIS_HASH_PREFIX = 'demo:';

/** 咨询记录的标记：会话 id 固定 */
export const DEMO_CONSULT_SESSION_ID = 'demo-session';

type DemoSubmissionSeed = {
	id: string;
	name: string;
	difficulty: number;
	/** 距今多少天前提交 */
	daysAgo: number;
	status: Submission['submitStatus'];
	score: number | null;
	/**
	 * 执行特征。
	 *
	 * 示例数据是「演示体检与咨询长什么样」用的，因此必须带上真实的量级：
	 * 全空的 metrics 会让「代码习惯」小节在演示里渲染成一片空白，
	 * 用户看不出这个功能存在。数值取洛谷同难度题的常见区间。
	 */
	metrics: Submission['metrics'];
};

const SEEDS: readonly DemoSubmissionSeed[] = [
	{ id: 'P1048', name: '[NOIP 2005 普及组] 采药', difficulty: 2, daysAgo: 27, status: 'AC', score: 100, metrics: { language: 'C++20', timeMs: 18, memoryKb: 1612, codeLength: 742 } },
	{ id: 'P1996', name: '约瑟夫问题', difficulty: 2, daysAgo: 26, status: 'AC', score: 100, metrics: { language: 'C++20', timeMs: 12, memoryKb: 1456, codeLength: 613 } },
	{ id: 'P1102', name: 'A-B 数对', difficulty: 2, daysAgo: 25, status: 'WA', score: 40, metrics: { language: 'C++20', timeMs: 31, memoryKb: 2104, codeLength: 928 } },
	{ id: 'P1102', name: 'A-B 数对', difficulty: 2, daysAgo: 25, status: 'AC', score: 100, metrics: { language: 'C++20', timeMs: 29, memoryKb: 2108, codeLength: 951 } },
	{ id: 'P1162', name: '填涂颜色', difficulty: 2, daysAgo: 22, status: 'AC', score: 100, metrics: { language: 'C++20', timeMs: 24, memoryKb: 1740, codeLength: 1104 } },
	{ id: 'P1824', name: '[USACO05FEB] 进击的奶牛 Aggressive Cows G', difficulty: 2, daysAgo: 21, status: 'AC', score: 100, metrics: { language: 'C++20', timeMs: 15, memoryKb: 1520, codeLength: 687 } },
	{ id: 'P1160', name: '队列安排', difficulty: 3, daysAgo: 18, status: 'TLE', score: 30, metrics: { language: 'C++20', timeMs: 1003, memoryKb: 3320, codeLength: 1642 } },
	{ id: 'P1160', name: '队列安排', difficulty: 3, daysAgo: 18, status: 'AC', score: 100, metrics: { language: 'C++20', timeMs: 46, memoryKb: 3344, codeLength: 1718 } },
	{ id: 'P1219', name: '[USACO1.5] 八皇后 Checker Challenge', difficulty: 3, daysAgo: 15, status: 'AC', score: 100, metrics: { language: 'C++20', timeMs: 27, memoryKb: 1848, codeLength: 835 } },
	{ id: 'P2678', name: '[NOIP 2015 提高组] 跳石头', difficulty: 3, daysAgo: 14, status: 'WA', score: 50, metrics: { language: 'C++20', timeMs: 22, memoryKb: 1604, codeLength: 803 } },
	{ id: 'P1908', name: '逆序对', difficulty: 3, daysAgo: 11, status: 'AC', score: 100, metrics: { language: 'C++20', timeMs: 89, memoryKb: 4892, codeLength: 1426 } },
	{ id: 'P1113', name: '[USACO02FEB] 杂务', difficulty: 3, daysAgo: 9, status: 'AC', score: 100, metrics: { language: 'C++20', timeMs: 33, memoryKb: 2216, codeLength: 1047 } },
	{ id: 'P4017', name: '最大食物链计数', difficulty: 3, daysAgo: 8, status: 'TLE', score: 60, metrics: { language: 'C++20', timeMs: 1001, memoryKb: 2980, codeLength: 1290 } },
	{ id: 'P3372', name: '【模板】线段树 1', difficulty: 4, daysAgo: 5, status: 'WA', score: 20, metrics: { language: 'C++20', timeMs: 137, memoryKb: 9216, codeLength: 2483 } },
	{ id: 'P3372', name: '【模板】线段树 1', difficulty: 4, daysAgo: 5, status: 'AC', score: 100, metrics: { language: 'C++20', timeMs: 141, memoryKb: 9220, codeLength: 2531 } },
	{ id: 'P3373', name: '【模板】线段树 2', difficulty: 4, daysAgo: 3, status: 'WA', score: 10, metrics: { language: 'C++20', timeMs: 158, memoryKb: 9472, codeLength: 3086 } },
	{ id: 'P1880', name: '[NOI1995] 石子合并', difficulty: 4, daysAgo: 1, status: 'WA', score: 0, metrics: { language: 'C++20', timeMs: 74, memoryKb: 3612, codeLength: 1904 } },
];

/** 提交编号基线：9e9 以上，远离洛谷（约 2.5e8）与 Codeforces（约 3e7）的真实编号区间 */
const DEMO_SUBMIT_ID_BASE = 9_000_000_001;

const DAY_MS = 24 * 60 * 60 * 1000;

/** 示例提交记录。日期按「距今 N 天」生成，示例数据因此永远看起来是最近的 */
export function buildDemoSubmissions(now: Date = new Date()): Submission[] {
	return SEEDS.map((seed, index) => ({
		platform: 'Luogu',
		submitId: DEMO_SUBMIT_ID_BASE + index,
		submitTime: new Date(now.getTime() - seed.daysAgo * DAY_MS),
		submitStatus: seed.status,
		submitScore: seed.score,
		submitContest: null,
		problem: {
			platform: 'Luogu',
			id: seed.id,
			name: seed.name,
			difficulty: seed.difficulty,
			// 示例数据是洛谷题，没有平台标签
			tags: [],
		},
		metrics: { ...seed.metrics },
	}));
}

/** 示例提交记录的主键，移除时按它精确删除 */
export function demoSubmissionKeys(): SubmissionKey[] {
	return SEEDS.map((_seed, index) => ['Luogu', DEMO_SUBMIT_ID_BASE + index]);
}

export const DEMO_ANALYSIS_RESULT: AnalysisResult = {
	summary:
		'近四周以洛谷 2–3 档题为主，通过率约六成；最近一周开始接触线段树，模板题已通过但区间乘加仍卡在 WA。',
	suggestions: [
		{
			category: '巩固旧知识点',
			title: '先把线段树 2 的懒标记写对，再谈应用',
			detail:
				'P3373 的 WA 集中在区间乘加的标记下推顺序上：先下传乘法再下传加法，标记合并时要带上父节点的乘法系数。',
			relatedProblems: [
				{
					platform: 'Luogu',
					id: 'P3373',
					name: '【模板】线段树 2',
					difficulty: 4,
					source: 'submission',
					reason: '区间乘加的懒标记，是所有应用题的地基',
				},
			],
			basis: '近 7 天 P3373 提交 1 次、得分 10；P3372 同一周从 WA 20 分到 AC',
		},
		{
			category: '巩固旧知识点',
			title: '跳石头与石子合并各补一次正解',
			detail:
				'两题都属于「思路对但边界写错」：二分check 的边界取闭区间还是开区间、区间 DP 的断点枚举范围，都需要固定写法。',
			relatedProblems: [
				{
					platform: 'Luogu',
					id: 'P2678',
					name: '[NOIP 2015 提高组] 跳石头',
					difficulty: 3,
					source: 'submission',
					reason: '二分的边界处理需要固定成一种写法',
				},
				{
					platform: 'Luogu',
					id: 'P1880',
					name: '[NOI1995] 石子合并',
					difficulty: 4,
					source: 'submission',
					reason: '区间 DP 的断点枚举范围容易写漏',
				},
			],
			basis: 'P2678 得分 50、P1880 得分 0，均未 AC',
		},
		{
			category: '接触新知识点',
			title: '把拓扑排序与 DP 串起来',
			detail:
				'杂务已 AC、最大食物链计数 TLE：差别在于后者需要在拓扑序上做计数 DP，而不是只求一个拓扑序。',
			relatedProblems: [
				{
					platform: 'Luogu',
					id: 'P4017',
					name: '最大食物链计数',
					difficulty: 3,
					source: 'submission',
					reason: '卡点在拓扑序上的计数，而不是拓扑序本身',
				},
			],
			basis: 'P1113 AC 而 P4017 TLE 60 分，说明卡点在计数而非拓扑序本身',
		},
	],
};

export const DEMO_CONSULT_QUESTION = '线段树的基本原理学完了，接下来做什么应用？';

export const DEMO_CONSULT_RESULT: ConsultResult = {
	reply: [
		'先别急着上树链剖分这类重型应用，把**懒标记的正确性**补掉，再做两个方向的题目。',
		'',
		'- **先修标记下推**：区间乘加是线段树最容易写错的一步，写不对后面所有应用都会带着同一个 bug。',
		'- **再做「线段树 + 离线」**：把询问离线排序，用线段树维护扫描位置，这是最常见的应用形态。',
		'- **最后碰树上问题**：把序列换成树上的 DFS 序，线段树就能处理子树与路径查询。',
		'',
		'按你现在的节奏（每周约 40 题），这一周做完下面两道加一道模板就够，不必贪多。',
	].join('\n'),
	problems: [
		{
			platform: 'Luogu',
			id: 'P3373',
			name: '【模板】线段树 2',
			difficulty: 4,
			source: 'pack-luogu-lyj-04-advanced-ds',
			reason: '区间乘加的懒标记，是所有应用题的地基',
		},
		{
			platform: 'Luogu',
			id: 'P1880',
			name: '[NOI1995] 石子合并',
			difficulty: 4,
			source: 'pack-luogu-lyj-05-dp',
			reason: '区间 DP 的经典题，与线段树的分治思路互补',
		},
	],
	kbRefs: [
		{
			id: 'pack-luogu-lyj-04-advanced-ds',
			kind: 'pack',
			note: '线段树与可持久化线段树都在这个题单里',
		},
	],
	gaps: [
		{
			topic: '线段树优化建图',
			reason: '知识库题单只覆盖经典应用，没有涉及用线段树节点建图这类技巧',
		},
	],
};

/** 写入示例数据。已存在的示例记录会被覆盖，重复点击不会堆出重复数据 */
export async function loadDemoData(now: Date = new Date()): Promise<void> {
	const submissions = buildDemoSubmissions(now);

	await db.transaction(
		'rw',
		[db.submissions, db.analysisLog, db.consultLog],
		async () => {
			await putSubmissions(submissions);

			const existingAnalysis = await db.analysisLog.toArray();
			const demoAnalysisIds = existingAnalysis
				.filter((entry) => entry.inputHash.startsWith(DEMO_ANALYSIS_HASH_PREFIX))
				.map((entry) => entry.id)
				.filter((id): id is number => id !== undefined);

			if (demoAnalysisIds.length > 0) {
				await db.analysisLog.bulkDelete(demoAnalysisIds);
			}

			await db.analysisLog.add({
				createdAt: new Date(now.getTime() - 2 * DAY_MS),
				result: DEMO_ANALYSIS_RESULT,
				inputSummary: '示例数据',
				// 永远不等于真实指纹：示例记录不该让「输入未变化」的判定被带偏
				inputHash: `${DEMO_ANALYSIS_HASH_PREFIX}analysis`,
				submissionCount: submissions.length,
				rejected: [],
			});

			await db.consultLog.where('sessionId').equals(DEMO_CONSULT_SESSION_ID).delete();
			await db.consultLog.add({
				createdAt: new Date(now.getTime() - DAY_MS),
				sessionId: DEMO_CONSULT_SESSION_ID,
				question: DEMO_CONSULT_QUESTION,
				result: DEMO_CONSULT_RESULT,
				rejected: [],
				inputSummary: '示例数据 · 提交 17 / 共 17 条',
			});
		},
	);
}

/** 精确移除示例数据，不触碰用户自己的提交、分析与咨询记录 */
export async function removeDemoData(): Promise<void> {
	await db.transaction(
		'rw',
		[db.submissions, db.analysisLog, db.consultLog],
		async () => {
			await db.submissions.bulkDelete(demoSubmissionKeys());

			const logs = await db.analysisLog.toArray();
			const demoIds = logs
				.filter((entry) => entry.inputHash.startsWith(DEMO_ANALYSIS_HASH_PREFIX))
				.map((entry) => entry.id)
				.filter((id): id is number => id !== undefined);

			if (demoIds.length > 0) {
				await db.analysisLog.bulkDelete(demoIds);
			}

			await db.consultLog.where('sessionId').equals(DEMO_CONSULT_SESSION_ID).delete();
		},
	);
}

/** 本机是否还留着示例数据 */
export async function hasDemoData(): Promise<boolean> {
	const [submissions, consultTurns, logs] = await Promise.all([
		db.submissions.bulkGet(demoSubmissionKeys()),
		db.consultLog.where('sessionId').equals(DEMO_CONSULT_SESSION_ID).count(),
		db.analysisLog.toArray(),
	]);

	return (
		submissions.some((row) => row !== undefined) ||
		consultTurns > 0 ||
		logs.some((entry) => entry.inputHash.startsWith(DEMO_ANALYSIS_HASH_PREFIX))
	);
}

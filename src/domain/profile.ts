/**
 * 用户画像：本机维护、供 AI 教练使用的自我描述。
 *
 * 字段是**结构化**的，而不是三段自由文本：水平定位用受控枚举，
 * 每周可投入题量用数字。理由是这两项会被 prompt 渲染成不同的句子——
 * 「入门」与「XCPC 专攻某块」需要的建议粒度完全不同，而「每周 40 题」
 * 与「每周 200 题」直接决定推荐量的上限，自由文本写不出这种可计算约束。
 *
 * 结构化的代价是**不引入多套 prompt**：只有一份模板，字段渲染成画像小节里
 * 的不同句子。改画像因此不需要动 `PROMPT_VERSION`，也不会让历史体检失去连续性。
 *
 * 解析器对未知字段宽容（忽略）、对缺失字段严格（报错），
 * 增删字段时应同步提升备份包的 `schemaVersion`。
 */

/** 水平定位。刻意不做成连续数值：模型只需要粗粒度档位，档位间的过渡由 focus 与目标描述承担 */
export const PROFILE_LEVELS = [
	"unspecified",
	"beginner",
	"competitive",
	"xcpc",
] as const;

export type ProfileLevel = (typeof PROFILE_LEVELS)[number];

/** 界面选项与 prompt 渲染共用同一份文案，避免两处各写一遍而漂移 */
export const PROFILE_LEVEL_LABELS: Record<ProfileLevel, string> = {
	unspecified: "未说明",
	beginner: "入门：刚开始接触算法竞赛",
	competitive: "有算法竞赛经验：打 Codeforces / AtCoder 等",
	xcpc: "XCPC 队伍成员：专攻某一块知识点",
};

const levelSet: ReadonlySet<string> = new Set(PROFILE_LEVELS);

export function isProfileLevel(value: unknown): value is ProfileLevel {
	return typeof value === "string" && levelSet.has(value);
}

/**
 * 训练目标。
 *
 * 与 `level`（水平定位）刻意分开：水平决定「建议的粒度」，目标决定「平台广度与是否该打比赛」。
 * 蓝桥杯这类省赛/校赛在洛谷单平台刷专题题单就够了；XCPC 需要 Codeforces / AtCoder / 牛客
 * 的题风与赛制适应，还必须打比赛（或 VP）——这两件事自由文本写不准，模型也推不稳。
 *
 * `other` 是兜底：目标不在枚举里时，策略退回通用教练口吻，具体内容由 `longTermGoal` 承担。
 */
export const PROFILE_GOALS = [
	"unspecified",
	"lanqiao",
	"xcpc",
	"other",
] as const;

export type ProfileGoal = (typeof PROFILE_GOALS)[number];

/** 界面选项与 prompt 渲染共用同一份文案，避免两处各写一遍而漂移 */
export const PROFILE_GOAL_LABELS: Record<ProfileGoal, string> = {
	unspecified: "未说明",
	lanqiao: "蓝桥杯 / 省赛 / 校赛：单平台专题训练即可",
	xcpc: "XCPC / ICPC：多平台训练 + 实战比赛",
	other: "其他目标（详见长期目标）",
};

const goalSet: ReadonlySet<string> = new Set(PROFILE_GOALS);

export function isProfileGoal(value: unknown): value is ProfileGoal {
	return typeof value === "string" && goalSet.has(value);
}

export type UserProfile = {
	/** 希望被称呼的名字，可为空 */
	displayName: string;
	/** 水平定位 */
	level: ProfileLevel;
	/** 训练目标：决定平台广度与是否建议打比赛 */
	goal: ProfileGoal;
	/** 专攻方向与薄弱点，自由文本 */
	focus: string;
	/** 短期目标：过完某个题单、学会某个知识点、某场比赛前冲刺 */
	shortTermGoal: string;
	/** 长期目标：蓝桥杯省二、CF 橙名、XCPC 银牌等 */
	longTermGoal: string;
	/** 每周可投入的题量；null 表示未填写。它决定建议的推荐量上限 */
	weeklyProblems: number | null;
	/** 补充说明：时间安排、伤病、赛制约束等 */
	notes: string;
	updatedAt: Date;
};

export function emptyUserProfile(updatedAt: Date = new Date()): UserProfile {
	return {
		displayName: "",
		level: "unspecified",
		goal: "unspecified",
		focus: "",
		shortTermGoal: "",
		longTermGoal: "",
		weeklyProblems: null,
		notes: "",
		updatedAt,
	};
}

/**
 * 画像是否等于「什么都没填」。
 *
 * 引导流程用它判断该不该把用户当成新手；备份恢复后也用它决定是否提示补全画像。
 * 判据只看内容不看 `updatedAt`：原样再保存一次不该改变结论。
 */
export function isProfileBlank(profile: UserProfile | null): boolean {
	if (profile === null) {
		return true;
	}

	return (
		profile.displayName.trim() === "" &&
		profile.level === "unspecified" &&
		profile.goal === "unspecified" &&
		profile.focus.trim() === "" &&
		profile.shortTermGoal.trim() === "" &&
		profile.longTermGoal.trim() === "" &&
		profile.weeklyProblems === null &&
		profile.notes.trim() === ""
	);
}

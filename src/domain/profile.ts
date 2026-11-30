/**
 * 用户画像：本机维护、供 AI 教练使用的自我描述。
 *
 * 目前还没有录入界面（见 TODO「用户画像 + 跟课题单录入」），
 * 但备份包已经把画像当作一等数据，因此先固定最小字段集：
 * 解析器对**未知字段宽容**（忽略）、对**缺失字段严格**（报错），
 * 后续增删字段时应同步提升备份包的 schemaVersion。
 */
export type UserProfile = {
	/** 希望被称呼的名字，可为空 */
	displayName: string;
	/** 练习目标，自由文本 */
	goal: string;
	/** 补充说明：薄弱点、时间安排等，会作为教练上下文 */
	notes: string;
	updatedAt: Date;
};

export function emptyUserProfile(updatedAt: Date = new Date()): UserProfile {
	return {
		displayName: "",
		goal: "",
		notes: "",
		updatedAt,
	};
}

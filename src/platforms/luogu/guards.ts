import type { Verdict } from "../../domain/submission";
import { VERDICTS } from "./contract";

/**
 * 洛谷特有的判定守卫。
 *
 * 通用基元（`isObject` / `isInteger` / …）已上移到 `platforms/guards.ts`，
 * 这里只保留与洛谷 `Verdict` 枚举绑定、其他平台无法复用的部分。
 */
export function isVerdict(value: unknown): value is Verdict {
	return typeof value === "string" && VERDICTS.has(value as Verdict);
}

import type { Platform } from "../../domain/platform";
import type { Submission } from "../../domain/submission";

export const LUOGU_PLATFORM: Platform = "Luogu";
export const LUOGU_SOURCE = "luogu";

export const LUOGU_RECORD_LIST_PATH = "/record/list";
export const LUOGU_CONTENT_ONLY_HEADER = "x-lentille-request";
export const LUOGU_CONTENT_ONLY_VALUE = "content-only";
export const LUOGU_PAGE_DELAY_MS = 300;

/**
 * 直接在 parse 层转译成 verdict,
 * 不排除未来洛谷官方增加新状态码的风险
 */
export const STATUS_TO_VERDICT: Partial<
 Record<number, Submission["submitStatus"]>
> = {
  2: "CE",
  3: "OLE",
  4: "MLE",
  5: "TLE",
  6: "WA",
  7: "RE",
  11: "UKE",
  12: "AC",
  14: "NAC",
};

/**
 * `language` 整数 ID → 语言名称。
 *
 * 来源：`/_lfe/config` 的 `codeLanguages`（契约 §5.1，2026-10-28 免登录实测）。
 * 标 † 的 `disabled:true` 语言已不再可选，但历史记录里仍会出现，因此映射必须保留。
 *
 * 查不到时返回 `null` 而不是 `Language ${id}`：编造一个不存在的语言名会让
 * 「语言分布」统计里凭空多出一档，而未知 ID 本来就该被当作「没取到」。
 */
export const LANGUAGE_NAMES: Partial<Record<number, string>> = {
  0: "Invalid",
  1: "Pascal",
  2: "C",
  3: "C++98",
  4: "C++11",
  5: "提交答案",
  6: "Python 2",
  7: "Python 3",
  8: "Java 8",
  9: "Node.js LTS",
  10: "Shell",
  11: "C++14",
  12: "C++17",
  13: "Ruby",
  14: "Go",
  15: "Rust",
  16: "PHP",
  17: "C# Mono",
  18: "Visual Basic Mono",
  19: "Haskell",
  20: "Kotlin/Native",
  21: "Kotlin/JVM",
  22: "Scala",
  23: "Perl",
  24: "PyPy 2",
  25: "PyPy 3",
  26: "文言",
  27: "C++20",
  28: "C++14 (GCC 9)",
  29: "F#.NET",
  30: "OCaml",
  31: "Julia",
  32: "Lua",
  33: "Java 21",
  34: "C++23",
};

export type RawLuoguRecord = {
  id: number;
  status: number;
	score: number | null;
	submitTime: number;
	contest: Record<string, unknown> | null;
	/** 整数语言 ID；列表层实测恒有值 */
	language: number | null;
	/** 运行耗时（毫秒）。CE 记录实测为 0 而非 null */
	time: number | null;
	/** 运行内存（KB）。CE 记录实测为 0 而非 null */
	memory: number | null;
	/** 源码字节数 */
	sourceCodeLength: number | null;
  problem: {
    pid: string,
    name: string,
    difficulty: number | null,
  };
};
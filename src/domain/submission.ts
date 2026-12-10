import type { Platform } from './platform';
import type { Problem } from './problem';
export type Verdict = "CE" | "OLE" | "MLE" | "TLE" | "WA" | "RE" | "UKE" | "AC" | "NAC";

/*
Submission 数据结构示意图
└─ platform
    └─ submit // 单次提交记录
        ├─ id
        ├─ time
        ├─ score
        ├─ status  // 提交结果（与平台原始 status 含义不同）
        ├─ contest // 是否在比赛中提交
        ├─ metrics // 提交本身的执行特征（语言 / 耗时 / 内存 / 代码长度）
        └─ problem // 提交题目
            ├─ id
            ├─ name
            └─ difficulty
 */
export type Submission = {
  platform: Platform;
  submitId: number;
  submitTime: Date;
  submitStatus: Verdict;
  submitScore: number | null;
  submitContest: Record<string, unknown> | null;
  problem: Problem;
  /**
   * 提交本身的执行特征（语言 / 耗时 / 内存 / 代码长度）。
   *
   * 四个字段全部**可空**：QOJ 列表页不提供代码长度，AtCoder 不提供内存，
   * 旧版导入包与库里已有的记录更是整块缺失。缺失一律是 `null` 而不是 `0`——
   * 「没测出耗时」与「耗时 0ms」是两件事，把前者当成后者会让统计凭空多出一批零值。
   */
  metrics: SubmissionMetrics;
};

/**
 * 一次提交的执行特征。
 *
 * 全部来自各平台**提交列表**接口已经返回的字段，不需要额外请求，也不涉及源码：
 * - 洛谷 `record/list`：`language`（整数 ID）+ `time`(ms) + `memory`(KB) + `sourceCodeLength`(字节)
 * - Codeforces `user.status`：`programmingLanguage` + `timeConsumedMillis` + `memoryConsumedBytes`；无代码长度
 * - AtCoder（kenkoooo）：`language` + `execution_time`(ms) + `length`(字节)；无内存
 * - 牛客 HTML：`cells[4]`(ms) + `cells[5]`(KB) + `cells[6]`(字节) + `cells[7]`
 * - QOJ HTML：`cells[4]`(如 "18ms") + `cells[5]`(如 "4456kb") + `cells[6]` + `cells[7]`(如 "7.6kb")
 *
 * 口径已统一到下列单位，解析层负责换算（CF 的内存是字节，QOJ 的代码长度是 KB 文本）。
 * `language` 保留平台原样的展示串而非归一化枚举：各家写法差异极大
 * （`"C++20"` / `"C++ 20 (gcc 12.2)"` / `"C++23 (GCC 14-64, msys2)"`），
 * 强行归一会丢掉编译器版本信息，而「是否长期固定用同一个版本」本身就有诊断价值。
 */
export type SubmissionMetrics = {
  /** 平台原样的语言展示串；洛谷的整数 ID 会在解析层查表转成名称 */
  language: string | null;
  /** 运行耗时，毫秒 */
  timeMs: number | null;
  /** 运行内存，KB */
  memoryKb: number | null;
  /** 源码字节数。注意是**字节**不是行数，也不是 token 数 */
  codeLength: number | null;
};

/** 四个字段全空：旧记录、平台不提供、或抓取时字段缺失时使用 */
export const EMPTY_SUBMISSION_METRICS: SubmissionMetrics = {
  language: null,
  timeMs: null,
  memoryKb: null,
  codeLength: null,
};

export type SubmissionKey = [platform: Platform, submitId: number];

export function submissionKey({ platform, submitId }: Submission): SubmissionKey {
  return [platform, submitId];
}

/**
 * 判定枚举全集。
 *
 * 原本只存在于洛谷的契约里，但导入校验与各平台映射都要用，
 * 且它是领域概念而非某个平台的私有约定，故上移到此处。
 */
export const VERDICTS: ReadonlySet<Verdict> = new Set<Verdict>([
  "CE",
  "OLE",
  "MLE",
  "TLE",
  "WA",
  "RE",
  "UKE",
  "AC",
  "NAC",
]);

export function isVerdict(value: unknown): value is Verdict {
  return typeof value === "string" && VERDICTS.has(value as Verdict);
}
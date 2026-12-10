import type { Submission, Verdict } from "../../domain/submission";
import { cellText } from "../dom";
import {
	NOWCODER_HEADER_HINTS,
	NOWCODER_PLATFORM,
} from "./contract";

/**
 * 牛客提交表格的 DOM 契约。
 *
 * 【实测 2026-11-30】九列：运行ID / 题目 / 运行结果 / 得分 / 运行时间(ms) /
 * 使用内存(KB) / 代码长度 / 使用语言 / 提交时间。
 * 这一页**没有任何 `data-*` 机器可读属性**，全部依赖 `textContent` 与 `href`。
 */

/**
 * 结果文本 → 领域判定。
 *
 * 【实测 2026-11-30】只有中文字符串，无数字枚举，实测 9 种取值。
 * 后端若改文案（简繁 / 英文 i18n）映射即失效，故未知串一律回落 `UKE`。
 */
export const NOWCODER_VERDICT: Partial<Record<string, Verdict>> = {
	答案正确: "AC",
	答案错误: "WA",
	运行超时: "TLE",
	段错误: "RE",
	编译错误: "CE",
	内存超限: "MLE",
	执行出错: "RE",
	浮点错误: "RE",
	运行错误: "RE",
};

function invalid(detail: string): Error {
	return new Error(`牛客提交行结构异常：${detail}`);
}

/**
 * 把 `"2024-12-13 02:34:59"` 按站内 `UTC+8` 解释。
 *
 * 该文本**不带时区**，`new Date("2024-12-13 02:34:59")` 在 Safari 得到
 * Invalid Date，因此必须显式拼出偏移量再解析。
 */
export function parseNowCoderTime(text: string): Date | null {
	const matched =
		/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(text.trim());

	if (matched === null) {
		return null;
	}

	const iso = `${matched[1]}-${matched[2]}-${matched[3]}T${matched[4]}:${matched[5]}:${matched[6]}+08:00`;
	const date = new Date(iso);

	return Number.isNaN(date.getTime()) ? null : date;
}

/** 页面文本里的总提交数，形如 `362 次提交`；取不到返回 null */
export function readNowCoderTotal(root: ParentNode): number | null {
	// Document 自身的 textContent 为 null，必须落到 body / documentElement 上取
	const scope = root as Partial<Document>;
	const element = scope.body ?? scope.documentElement ?? root;
	const text = (element.textContent ?? "").replace(/\s+/g, " ");
	const matched = /(\d+)\s*次提交/.exec(text);

	return matched === null ? null : Number(matched[1]);
}

function findSubmissionsTable(root: ParentNode): Element | null {
	for (const table of root.querySelectorAll("table")) {
		const headers = [...table.querySelectorAll("th")].map((cell) => cellText(cell));

		if (NOWCODER_HEADER_HINTS.every((hint) => headers.some((header) => header.includes(hint)))) {
			return table;
		}
	}

	return null;
}

function readSubmitId(row: Element, cells: Element[]): number {
	const link = row.querySelector('a[href*="submissionId="]');
	const fromHref = /submissionId=(\d+)/.exec(link?.getAttribute("href") ?? "");

	if (fromHref !== null) {
		return Number(fromHref[1]);
	}

	// 兜底：文本即纯数字，无 "#" 前缀
	const text = cellText(cells[0]);

	if (/^\d+$/.test(text)) {
		return Number(text);
	}

	throw invalid("缺少可解析的提交 id");
}

function parseRow(row: Element): Submission {
	const cells = [...row.querySelectorAll("td")];

	if (cells.length < 9) {
		throw invalid(`列数不足（${String(cells.length)} 列，期望 9 列）`);
	}

	const submitId = readSubmitId(row, cells);

	const problemLink = row.querySelector('a[href*="/acm/problem/"]');
	const problemHref = problemLink?.getAttribute("href") ?? "";
	const problemMatched = /\/acm\/problem\/(\d+)/.exec(problemHref);

	if (problemMatched === null) {
		throw invalid(`提交 ${String(submitId)} 缺少题目链接`);
	}

	const name = cellText(problemLink);
	const statusText = cellText(cells[2]);
	const scoreText = cellText(cells[3]);
	const score = scoreText === "" ? null : Number(scoreText);
	const submitTime = parseNowCoderTime(cellText(cells[8]));

	if (submitTime === null) {
		throw invalid(`提交 ${String(submitId)} 的提交时间不可解析：${cellText(cells[8])}`);
	}

	return {
		platform: NOWCODER_PLATFORM,
		submitId,
		submitTime,
		submitStatus: NOWCODER_VERDICT[statusText] ?? "UKE",
		// 行内只有"得分"，没有满分；无法判断得分率，因此保留原值即可
		submitScore: score !== null && Number.isFinite(score) ? score : null,
		// HTML 通道不返回比赛 id
		submitContest: null,
		problem: {
			platform: NOWCODER_PLATFORM,
			id: problemMatched[1],
			name: name === "" ? problemMatched[1] : name,
			// 该页既不提供难度也不提供标签
			difficulty: null,
			tags: [],
		},
		metrics: readMetrics(cells),
	};
}

/**
 * 读执行特征列。
 *
 * 契约 §A 的表头固定 9 列，按 `cells` 的**零基下标**（与本文件其余取值一致）：
 * `cells[4]` 运行时间(ms) / `cells[5]` 使用内存(KB) / `cells[6]` 代码长度(字节) /
 * `cells[7]` 使用语言。契约文档里的 `td[1]…td[9]` 是一基编号，勿混用。
 *
 * 契约注明 CE/RE 的耗时可能为 `0`——那是真实的 0 而非缺失，因此只把
 * 「非数字 / 空串」归一为 null，不把 0 当成缺失。
 */
function readMetrics(cells: Element[]): Submission["metrics"] {
	const language = cellText(cells[7]);

	return {
		language: language === "" ? null : language,
		timeMs: readCellNumber(cells[4]),
		memoryKb: readCellNumber(cells[5]),
		codeLength: readCellNumber(cells[6]),
	};
}

/** 单元格文本 → 数字；空串或非数字归一为 null，0 是有效值 */
function readCellNumber(cell: Element | undefined): number | null {
	const text = cellText(cell);

	if (text === "") {
		return null;
	}

	const value = Number(text);

	return Number.isFinite(value) ? value : null;
}

/**
 * 从一页个人提交档案里取出全部记录。
 *
 * 先校验表头再解析：这一页没有机器可读属性，静默跳过错误行会让"改版"
 * 表现为"数据变少"，比直接报错更危险。
 */
export function parseNowCoderSubmissions(root: ParentNode): Submission[] {
	const table = findSubmissionsTable(root);

	if (table === null) {
		throw new Error(
			"牛客提交表格结构异常：未找到含「运行ID / 运行结果 / 提交时间」表头的表格，" +
				"站点可能已改版。",
		);
	}

	const rows = [...table.querySelectorAll("tr")].filter(
		(row) => row.querySelectorAll("td").length >= 9,
	);

	return rows.map((row) => parseRow(row));
}

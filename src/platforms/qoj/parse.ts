import type { Submission, Verdict } from "../../domain/submission";
import { cellText } from "../dom";
import { isValidDateString } from "../guards";
import { QOJ_PLATFORM } from "./contract";

/**
 * QOJ 提交表格的 DOM 契约。
 *
 * 【实测 2026-11-30】行结构（`cells` 零基下标）：
 * `cells[0] a[href=/submission/{id}]` · `cells[1] a[href=/contest/{cid}/problem/{pid}]` ·
 * `cells[2] 用户名` · `cells[3] a.uoj-score[data-score][data-full]` ·
 * `cells[4] 耗时` · `cells[5] 内存` · `cells[6] 语言` · `cells[7] 代码长度` ·
 * `cells[8] time[datetime]`。
 * 这里不按列序取值，一律按选择器定位——QOJ 曾调整过列顺序，选择器比下标稳。
 */

const SCORE_SELECTOR = ".uoj-score";
const PROBLEM_SELECTOR = 'a[href*="/problem/"]';
const TIME_SELECTOR = "time[datetime]";

function invalid(detail: string): Error {
	return new Error(`QOJ 提交行结构异常：${detail}`);
}

function readSubmitId(row: Element): number {
	const link = row.querySelector('a[href^="/submission/"]');
	const href = link?.getAttribute("href") ?? "";
	const fromHref = /^\/submission\/(\d+)/.exec(href);

	if (fromHref !== null) {
		return Number(fromHref[1]);
	}

	// 兜底：文本形如 "#720252"
	const text = (link?.textContent ?? "").trim().replace(/^#/, "");

	if (!/^\d+$/.test(text)) {
		throw invalid("缺少可解析的提交 id");
	}

	return Number(text);
}

function readProblem(row: Element): Submission["problem"] {
	const link = row.querySelector(PROBLEM_SELECTOR);

	if (link === null) {
		throw invalid("缺少题目链接");
	}

	const href = link.getAttribute("href") ?? "";
	const withContest = /\/contest\/(\d+)\/problem\/(\d+)/.exec(href);

	let problemId: string;

	if (withContest !== null) {
		problemId = withContest[2];
	} else {
		const plain = /\/problem\/(\d+)/.exec(href);

		if (plain === null) {
			throw invalid(`题目链接不可解析：${href}`);
		}

		problemId = plain[1];
	}

	// 文本形如 "#9545. Magical Set"：题号前缀需剥离，题名本身要保留
	const raw = (link.textContent ?? "").replace(/\s+/g, " ").trim();
	const name = raw.replace(/^#\d+\.\s*/, "").trim();

	return {
		platform: QOJ_PLATFORM,
		id: problemId,
		name: name === "" ? problemId : name,
		// QOJ 列表页既不提供难度也不提供标签
		difficulty: null,
		tags: [],
	};
}

/**
 * 解析分数属性。
 *
 * 【实测 2026-11-30】`data-score` / `data-full` 在 `Compile Error` 与 `AC, TL`
 * 两行为 **null**，`Number(null) === 0` 会把它们误判成零分，因此必须显式判空。
 */
function readScore(row: Element, attribute: string): number | null {
	const raw = row.querySelector(SCORE_SELECTOR)?.getAttribute(attribute)?.trim();

	if (raw === undefined || raw === "") {
		return null;
	}

	const value = Number(raw);

	return Number.isFinite(value) ? value : null;
}

/**
 * 结果文本 → 领域判定。
 *
 * 顺序即优先级：先 `AC` 前缀（覆盖 `AC ✓` / `AC, TL`），再关键字，
 * 最后才看纯数字；纯数字是**部分分**，满分不恒为 100（实测有 10/25/110/999）。
 */
export function parseQojVerdict(
	text: string,
	score: number | null,
	full: number | null,
): Verdict {
	const normalized = text.replace(/\s+/g, " ").trim();

	if (normalized === "") {
		return "UKE";
	}

	if (normalized.startsWith("AC")) {
		return "AC";
	}

	if (normalized.startsWith("Compile Error")) {
		return "CE";
	}

	if (normalized.startsWith("TL")) {
		return "TLE";
	}

	if (normalized.startsWith("RE")) {
		return "RE";
	}

	if (normalized.startsWith("WA")) {
		return "WA";
	}

	// 去掉"✓"后是纯数字：满分制，只能靠分数判断
	const numeric = normalized.replace(/✓/g, "").trim();

	if (!/^\d+(?:\.\d+)?$/.test(numeric)) {
		return "UKE";
	}

	if (score === null) {
		return "UKE";
	}

	if (full !== null && score >= full) {
		return "AC";
	}

	return score > 0 ? "NAC" : "WA";
}

function parseRow(row: Element): Submission {
	const submitId = readSubmitId(row);
	const scoreCell = row.querySelector(SCORE_SELECTOR);

	if (scoreCell === null) {
		throw invalid(`提交 ${String(submitId)} 缺少分数单元格`);
	}

	const score = readScore(row, "data-score");
	const full = readScore(row, "data-full");
	const datetime = row.querySelector(TIME_SELECTOR)?.getAttribute("datetime") ?? "";

	if (!isValidDateString(datetime)) {
		throw invalid(`提交 ${String(submitId)} 的时间缺少合法 ISO 8601 ${TIME_SELECTOR}`);
	}

	const contest = /\/contest\/(\d+)\/problem\//.exec(
		row.querySelector(PROBLEM_SELECTOR)?.getAttribute("href") ?? "",
	);

	return {
		platform: QOJ_PLATFORM,
		submitId,
		submitTime: new Date(datetime),
		submitStatus: parseQojVerdict(scoreCell.textContent ?? "", score, full),
		submitScore: score,
		submitContest: contest === null ? null : { contestId: Number(contest[1]) },
		problem: readProblem(row),
		metrics: readMetrics(row),
	};
}

/**
 * 读执行特征列。
 *
 * 表头（fixture 实测）：`# | Problem | Submitter | Result | Time | Memory |
 * Language | Length | Submit Time`，对应 `cells` 零基下标 0–8。
 * 契约 §3.6 只列到 `td[7] language` 与 `td[9] time`，**跳过了 `td[8]`**——
 * 按 fixture 的表头与取值（`"7.6kb"` / `"0.1kb"`）它是源码长度。
 *
 * **CE 行的耗时与内存是 `"/"`**——那不是 0，而是「没跑起来」，
 * 因此必须解析失败即 null，不能退化成 0。
 */
function readMetrics(row: Element): Submission["metrics"] {
	const cells = [...row.querySelectorAll("td")];
	const language = cellText(cells[6]);

	return {
		language: language === "" ? null : language,
		timeMs: parseQuantity(cellText(cells[4]), "ms"),
		memoryKb: parseQuantity(cellText(cells[5]), "kb"),
		codeLength: parseLengthToBytes(cellText(cells[7])),
	};
}

/**
 * 解析形如 `"18ms"` / `"4456kb"` 的量值文本。
 *
 * 只接受带单位的纯数字前缀：CE 行的 `"/"`、空串、以及任何其它文案都返回 null。
 * 单位大小写不敏感；单位不符也返回 null——宁可少一个数据点，也不要把秒当成毫秒。
 */
function parseQuantity(text: string, unit: string): number | null {
	const matched = new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*${unit}$`, "i").exec(text.trim());

	if (matched === null) {
		return null;
	}

	const value = Number(matched[1]);

	return Number.isFinite(value) ? value : null;
}

/**
 * QOJ 的 `Length` 列 → 字节。
 *
 * 取值形如 `"7.6kb"`，只保留一位小数，因此换算成字节后**精度约 ±51 字节**。
 * 这个误差对「代码长度的中位数」无影响，但不要拿它做字节级比较。
 *
 * 乘数取 1024：与同一张表的内存列口径一致。站点未公开该列究竟是 1000 还是 1024，
 * 两者相差 2.4%，远小于一位小数的舍入误差，故不深究。
 */
function parseLengthToBytes(text: string): number | null {
	const kilobytes = parseQuantity(text, "kb");

	return kilobytes === null ? null : Math.round(kilobytes * 1024);
}

/**
 * 从一页提交表格里取出全部提交记录。
 *
 * 判定"是提交行"的依据是存在 `.uoj-score` 单元格（只有提交行有），
 * 表头、分页器等其它 `tr` 会被静默跳过。
 */
export function parseQojSubmissions(root: ParentNode): Submission[] {
	const submissions: Submission[] = [];

	for (const row of root.querySelectorAll("tr")) {
		if (row.querySelector(SCORE_SELECTOR) === null) {
			continue;
		}

		submissions.push(parseRow(row));
	}

	return submissions;
}

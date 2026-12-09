import type { Platform } from './platform';
import type { Problem } from './problem';

/**
 * 题单粘贴解析：把用户粘贴的多行文本还原成题目列表。
 *
 * 只做**结构识别**，不抓题目名：`name` 一律为空串、`difficulty` 一律为 null，
 * 这与 `Problem` 的现有 schema 一致，也避免了任何网络请求——
 * 本模块是纯函数，零 I/O，可在任意上下文（含测试）直接调用。
 *
 * 支持的题号形态：
 * - 裸洛谷题号：`P1001`（大小写不敏感，统一归一为 `P1001`）
 * - 洛谷题目 URL：`https://www.luogu.com.cn/problem/P1001`
 * - Codeforces 题目 URL：`codeforces.com/problemset/problem/1234/B`
 * - Codeforces 比赛 URL：`codeforces.com/contest/1234/problem/B`
 *
 * 落库 id 约定（与 `Problem.id` 既有用法一致）：
 * - 洛谷：`P1001`
 * - Codeforces：`1234B`（比赛号 + 题号，题号归一为大写）
 */

export type ParsePastedProblemsResult = {
	problems: Problem[];
	/** 整行都没有可识别题号的原始文本，按原样保留，供界面提示用户 */
	ignoredLines: string[];
};

type ProblemMatch = {
	/** 匹配在该行内的起始下标，用于一行多题时保持书写顺序 */
	index: number;
	platform: Platform;
	id: string;
};

/** 裸洛谷题号；前后都不允许紧邻字母数字，避免把 `XP1001` 之类的片段当成题号 */
const BARE_LUOGU_ID = /(?<![A-Za-z0-9_])[Pp](\d+)(?![0-9A-Za-z_])/g;

/** 洛谷题目 URL；slug 允许下划线，兼容 `AT_abc001_a` 这类非 P 开头的题号 */
const LUOGU_URL = /(?:https?:\/\/)?(?:www\.)?luogu\.com\.cn\/problem\/([A-Za-z0-9_]+)/gi;

const CF_PROBLEMSET_URL =
	/(?:https?:\/\/)?(?:www\.)?codeforces\.com\/problemset\/problem\/(\d+)\/([A-Za-z]\d*)/gi;

const CF_CONTEST_URL =
	/(?:https?:\/\/)?(?:www\.)?codeforces\.com\/contest\/(\d+)\/problem\/([A-Za-z]\d*)/gi;

function normalizeLuoguId(raw: string): string {
	const trimmed = raw.trim();

	return /^p\d+$/i.test(trimmed) ? trimmed.toUpperCase() : trimmed;
}

function normalizeCodeforcesId(contestId: string, index: string): string {
	return `${contestId}${index.toUpperCase()}`;
}

function problemKey({ platform, id }: { platform: Platform; id: string }): string {
	return `${platform}\u0000${id}`;
}

/** 收集一行内的全部题号，按出现位置升序返回（同题重复出现交给外层去重） */
function matchLine(line: string): ProblemMatch[] {
	const matches: ProblemMatch[] = [];

	for (const match of line.matchAll(BARE_LUOGU_ID)) {
		matches.push({
			index: match.index,
			platform: 'Luogu',
			id: normalizeLuoguId(`P${match[1]}`),
		});
	}

	for (const match of line.matchAll(LUOGU_URL)) {
		matches.push({
			index: match.index,
			platform: 'Luogu',
			id: normalizeLuoguId(match[1]),
		});
	}

	for (const match of line.matchAll(CF_PROBLEMSET_URL)) {
		matches.push({
			index: match.index,
			platform: 'Codeforces',
			id: normalizeCodeforcesId(match[1], match[2]),
		});
	}

	for (const match of line.matchAll(CF_CONTEST_URL)) {
		matches.push({
			index: match.index,
			platform: 'Codeforces',
			id: normalizeCodeforcesId(match[1], match[2]),
		});
	}

	return matches.sort((left, right) => left.index - right.index);
}

/**
 * 解析粘贴文本。
 *
 * - 同一题（platform + id）只保留首次出现，跨行同样生效；
 * - 一行内可以有多题，全部提取并保持书写顺序；
 * - 空行（含纯空白行）不计入 `ignoredLines`，否则每次粘贴结尾的换行都会多出一条噪音。
 */
export function parsePastedProblems(text: string): ParsePastedProblemsResult {
	if (typeof text !== 'string') {
		throw new TypeError('parsePastedProblems 需要字符串输入');
	}

	const problems: Problem[] = [];
	const ignoredLines: string[] = [];
	const seen = new Set<string>();

	// 粘贴自文件时可能带上 BOM，先剥掉，避免首行题号被当成前面有字符
	for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
		if (line.trim() === '') {
			continue;
		}

		const matches = matchLine(line);

		if (matches.length === 0) {
			ignoredLines.push(line);
			continue;
		}

		for (const match of matches) {
			const key = problemKey(match);

			if (seen.has(key)) {
				continue;
			}

			seen.add(key);
			problems.push({
				platform: match.platform,
				id: match.id,
				name: '',
				difficulty: null,
				// 只解析题号，不抓题目详情，因此没有平台标签
				tags: [],
			});
		}
	}

	return { problems, ignoredLines };
}

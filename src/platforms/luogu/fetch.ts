import type { Submission } from "../../domain/submission";
import {
  LUOGU_CONTENT_ONLY_HEADER,
  LUOGU_CONTENT_ONLY_VALUE,
  LUOGU_RECORD_LIST_PATH,
  LUOGU_PAGE_DELAY_MS,
} from "./contract";
import {
  isObject,
  isPositiveInteger,
  isNonNegativeInteger,
} from "../guards";
import { normalizeResult, parseSubmissionsPage } from "./parse"

export type FetchProgress = {
  /** 已入库条数（增量模式下只计新增） */
  fetched: number;
  /**
   * 进度条分母。洛谷 `count` 是定期刷新的缓存计数器（偏低且滞后数分钟），
   * 只能当估算值，故取「计数器」与「已抓条数」的较大者，避免出现 1957/1955。
   */
  total: number;
};

type FetchSubmissionsOptions = {
  baseUrl?: string;
  knownMaxId?: number;
  signal?: AbortSignal;
  onProgress?: (progress: FetchProgress) => void;
};

type PageMeta = {
  count: number;
  perPage: number;
};

function readPageMeta(input: unknown): PageMeta {
  if (!isObject(input)) {
    throw new Error("响应必须是对象");
  }

  if (
    !isObject(input.data) ||
    !isObject(input.data.records)
  ) {
    throw new Error("响应中 data.records 格式不正确");
  }

  const { count, perPage } = input.data.records;

  if (!isNonNegativeInteger(count) || !isPositiveInteger(perPage)) {
    throw new Error("响应中 count 或 perPage 字段不合法");
  }

  return { count, perPage };
}

function assertSuccessEnvelope(input: unknown): void {
  if (!isObject(input)) {
    throw new Error("响应不是 json 对象");
  }

  if (input.template === "error") {
    const data = isObject(input.data) ? input.data : null;
    const message =
      data !== null && typeof data.errorMessage === "string"
        ? data.errorMessage
        : "洛谷接口返回错误信封";

    throw new Error(message);
  }

  if (input.status !== 200) {
    throw new Error(
      `洛谷接口返回失败状态：${String(input.status)}`
    );
  }

  if (input.template !== "record.list") {
    throw new Error(
      `响应 template 不正确：${String(input.template)}`
    );
  }

  const user = input.user;

  if (
    !isObject(user) ||
    !isPositiveInteger(user.uid)
  ) {
    throw new Error( "洛谷登录态失效，请先登录洛谷后重试");
  }
}

function getPageRecordsLength(input: unknown): number {
  if (
    !isObject(input) ||
    !isObject(input.data) ||
    !isObject(input.data.records)
  ) {
    throw new Error("响应中的 records 格式不正确");
  }

  return normalizeResult(input.data.records.result).length;
}

function sleep(
  milliseconds: number,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(new DOMException("请求已取消", "AbortError"));
      return;
    }

    const timer = globalThis.setTimeout(resolve, milliseconds);

    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("请求已取消", "AbortError"));
    }, { once: true });
  });
}

async function fetchPage(
  uid: number,
  page: number,
  baseUrl: string,
  signal?: AbortSignal,
): Promise<{
  meta: PageMeta;
  submissions: Submission[];
}> {
  const url = new URL(LUOGU_RECORD_LIST_PATH, baseUrl);
  url.searchParams.set("user", String(uid));
  url.searchParams.set("page", String(page));

  const response = await fetch(url, {
    method: "GET",
    credentials: "include",
    headers: {
      [LUOGU_CONTENT_ONLY_HEADER]: LUOGU_CONTENT_ONLY_VALUE,
    },
    signal,
  });

  let body: unknown;

  try {
    body = await response.json();
  } catch {
    throw new Error("洛谷返回的不是 JSON，登录态可能已失效");
  }

  assertSuccessEnvelope(body);

  if (!response.ok) {
    throw new Error( `洛谷 HTTP 请求失败：${response.status}`);
  }

  const meta = readPageMeta(body);
  const submissions = parseSubmissionsPage(body);
  const actualLength = getPageRecordsLength(body);

  if (actualLength !== submissions.length) {
    throw new Error("响应记录数量与解析结果不一致");
  }

  // 不再用 count 推算本页应有行数（count 偏低时末页实际行数必然更多），
  // 只保留上界检查：单页超过 perPage 说明分页语义已变更，属改版信号。
  if (submissions.length > meta.perPage) {
    throw new Error(
      `第 ${page} 页返回 ${submissions.length} 条，超过 perPage ${meta.perPage}`,
    );
  }

  return { meta, submissions };
}

/**
 * 抓取指定 uid 的提交记录。
 *
 * `count` 是缓存计数器，滞后数分钟且偏低，因此：
 * - 不用它计算末页行数，也不用 `ceil(count / perPage)` 当终止页码（会静默截断）；
 * - 不校验「去重条数 === count」，也容忍它在同步途中刷新；
 * - 终止只依赖列表本身：空页 / 短页 / 触达已知最大 id / 整页重复。
 *
 * 代价是「末页恰好满页」时会多请求一次空页，这是换取正确性的必要开销。
 */
export async function fetchSubmissions(
  uid: number,
  options: FetchSubmissionsOptions = {},
): Promise<Submission[]> {
  if (!isPositiveInteger(uid)) {
    throw new Error("uid 必须是正整数");
  }

  const baseUrl = options.baseUrl ?? window.location.origin;
  const knownMaxId = options.knownMaxId ?? 0;

  const collected: Submission[] = [];
  const seenIds = new Set<number>();
  let page = 1;
  let expectedPerPage: number | undefined;

  while (true) {
    if (page > 1) {
      await sleep(LUOGU_PAGE_DELAY_MS, options.signal);
    }

    const { meta, submissions } = await fetchPage(
      uid,
      page,
      baseUrl,
      options.signal,
    );

    // perPage 变化才会让「短页 = 末页」的判定失效；count 变化属缓存刷新，正常
    if (expectedPerPage === undefined) {
      expectedPerPage = meta.perPage;
    } else if (meta.perPage !== expectedPerPage) {
      throw new Error("分页期间 perPage 发生变化");
    }

    let freshRows = 0;

    for (const submission of submissions) {
      if (seenIds.has(submission.submitId)) {
        continue;
      }

      seenIds.add(submission.submitId);
      freshRows += 1;

      if (submission.submitId > knownMaxId) {
        collected.push(submission);
      }
    }

    options.onProgress?.({
      fetched: collected.length,
      total: Math.max(meta.count, collected.length),
    });

    // 越界页：列表已到底
    if (submissions.length === 0) {
      break;
    }

    // 增量抓取到达本地已知边界
    if (submissions.some((submission) => submission.submitId <= knownMaxId)) {
      break;
    }

    // 短页即末页
    if (submissions.length < meta.perPage) {
      break;
    }

    // 整页都是已见过的 id：服务端把越界页钳制回末页，防死循环
    if (page > 1 && freshRows === 0) {
      break;
    }

    page += 1;
  }

  return collected;
}

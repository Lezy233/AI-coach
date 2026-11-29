# Codeforces · 提交记录接口契约

> **verdict：✅ 可直连（官方公开 API）**
>
> 调研日期：2026-11-30（GMT+8）｜调研方式：`curl` 直连实测 + 真实浏览器（本机 Chromium）页面内探测 + 官方/第三方文档交叉验证
> 用途：判定"纯前端网页能否跨域直连"，产出可直接据此编写 TypeScript 守卫函数的字段级契约
>
> **标注约定**
> - 【实测 2026-11-30】= 当日真实请求观察到的行为，含状态码与响应片段。
> - 【文档/源码推断 + 链接】= 来自官方文档、第三方 API 文档或前端 bundle 的推断，未在当日复现。
> - 【未验证】= 无法证实，禁止据此编码。
>
> 索引：[总览](README.md) · Codeforces · [AtCoder](atcoder.md) · [QOJ](qoj.md) · [牛客](nowcoder.md)
>
> 本文不含实现代码。增量策略以"游标是什么、终止条件是什么"的文字描述给出。

---

## 1. 鉴权与 CORS

- **无需任何凭证**。官方文档明确"All methods can be requested anonymously"【文档/源码推断 + https://codeforces.com/apiHelp 】。本次全部请求均未携带 `Cookie`/`apiKey`，全部成功【实测 2026-11-30】。
- **CORS：`access-control-allow-origin: *`**，成功响应与错误响应均带【实测 2026-11-30】：

```
HTTP/2 200
content-type: application/json;charset=UTF-8
server: cloudflare
access-control-allow-origin: *
x-robots-tag: noai
```

```
HTTP/2 400
content-type: application/json;charset=UTF-8
access-control-allow-origin: *
{"status":"FAILED","comment":"handle: User with handle zzzz_not_exist_9999 not found"}
```

- **无预检开销**：`GET` + 仅 query 参数属 CORS 简单请求，浏览器不会发 `OPTIONS`。因此"错误也能被前端读到"（`400` 仍带 `ACAO: *`），错误处理可依赖 JSON 而非网络异常。
- API key 仅影响"私有数据"（如赛时 hack 详情）；提交记录属公开数据，**不需要 key**【文档/源码推断 + https://codeforces.com/apiHelp#Authorization 】。

## 2. 端点与响应契约

端点模板：`GET https://codeforces.com/api/user.status?handle={handle}&from={1-based}&count={n}`
辅助端点（本报告用到）：
- `GET https://codeforces.com/api/contest.list[?gym=true]` —— 比赛元数据（名称、`type`、`phase`、`startTimeSeconds`）
- `GET https://codeforces.com/api/problemset.recentStatus?count=1000` —— 全局最近提交（非按用户）
- `GET https://codeforces.com/api/contest.status?contestId={id}` —— 单场比赛提交

顶层信封（三字段固定）：`status: "OK" | "FAILED"`、`comment?: string`、`result?: Submission[]`【实测 2026-11-30】。

`Submission` 字段契约（类型/可空性来自全量 5519 条记录统计 + 文档）【实测 2026-11-30】：

| 字段路径 | 类型 | 可空 | 进入领域模型 | 说明 / 校验要点 |
|---|---|---|---|---|
| `id` | `number`（整数） | 否 | ✅ `submitId` | 全局自增，跨用户唯一；增量游标 |
| `contestId` | `number` | **是** | 间接（判定 `platform` 与 `submitContest`） | 缺失出现在 `problemsetName` 类题目（如 acmsguru） |
| `creationTimeSeconds` | `number`（unix 秒） | 否 | ✅ `submitTime`（×1000 → `Date`） | 秒级；同秒多提交时需靠 `id` 区分 |
| `relativeTimeSeconds` | `number` | 否 | — | 相对开赛秒数；**练习提交恒为 `2147483647`（INT32_MAX）**，实测 683/5519 条为该值 |
| `problem.contestId` | `number` | 是 | ✅ `problem.id` 组成 | 与顶层 `contestId` 同值（实测 5519/5519 一致） |
| `problem.problemsetName` | `string` | 是 | ✅ `problem.id` 组成 | 仅 acmsguru 等特殊题库出现 |
| `problem.index` | `string` | 否 | ✅ `problem.id` 组成 | 形如 `"E"`、`"B2"` |
| `problem.name` | `string` | 否 | ✅ `problem.name` | 英文题名，本地化字段 |
| `problem.type` | `"PROGRAMMING" \| "QUESTION"` | 否 | ❌ | **题面类型，不是赛制类型**；实测 5498 PROGRAMMING / 21 QUESTION |
| `problem.points` | `number` | 是 | 间接（`submitScore`） | 实测 3228/5519 存在 |
| `problem.rating` | `number` | **是** | ✅ `problem.difficulty` | 实测 4237/5519 存在；缺失≈未定级题 |
| `problem.tags` | `string[]` | 否 | ❌（可用作扩展） | 可为空数组（gym 题常见） |
| `author.members[]` | `{handle: string}[]` | 否 | ❌ | 组队提交时 >1 |
| `author.participantType` | 枚举，见 1.3 | 否 | 间接（`submitContest`） | 区分 赛内/练习/虚拟/打星 |
| `author.teamId` / `teamName` | `number` / `string` | 是 | ❌ | 仅组队/ghost |
| `author.ghost` | `boolean` | 否 | ❌ | |
| `author.startTimeSeconds` | `number` | 是 | 间接（`submitContest`） | 个人开赛时间（虚拟参赛者不同） |
| `programmingLanguage` | `string` | 否 | ❌（可用作扩展） | 形如 `"C++23 (GCC 14-64, msys2)"`，是展示串非稳定枚举 |
| `verdict` | 枚举，见 1.3 | **是**（文档标注 Can be absent） | ✅ `submitStatus` | 实测 5519/5519 均存在，但需按可空处理 |
| `testset` | `string`（`SAMPLES`/`PRETESTS`/`TESTS`/`CHALLENGES`/`TESTS1..TESTS10`） | 否 | ❌ | 决定"是否算系统测试终态" |
| `passedTestCount` | `number` | 否 | ❌ | |
| `timeConsumedMillis` | `number` | 否 | ❌（可用作扩展） | |
| `memoryConsumedBytes` | `number` | 否 | ❌（可用作扩展） | 字节 |
| `points` | `number` | 是 | ✅ `submitScore` | IOI 制有值；实测 898/5519 |
| `pointsInfo` | `string` | 是 | ❌ | **未在官方文档中列出**，实测 314/5519 出现，形如 `"0.000000"`；勿依赖 |

真实响应样例（数组截断至 2 条，字段完整）【实测 2026-11-30】：

```json
{
  "status": "OK",
  "result": [
    {
      "id": 397765878,
      "contestId": 2279,
      "creationTimeSeconds": 1794066910,
      "relativeTimeSeconds": 4810,
      "problem": {
        "contestId": 2279, "index": "E", "name": "Save Me!", "type": "PROGRAMMING",
        "points": 2250.0,
        "tags": ["brute force", "dfs and similar", "matrices", "meet-in-the-middle"]
      },
      "author": {
        "contestId": 2279, "participantId": 250064794,
        "members": [{ "handle": "tourist" }],
        "participantType": "CONTESTANT", "ghost": false, "room": 18,
        "startTimeSeconds": 1794062100
      },
      "programmingLanguage": "C++23 (GCC 14-64, msys2)",
      "verdict": "OK", "testset": "TESTS", "passedTestCount": 65,
      "timeConsumedMillis": 1765, "memoryConsumedBytes": 102400
    },
    { "id": 397764659, "…": "同上结构，verdict=WRONG_ANSWER, testset=PRETESTS, passedTestCount=24, points 字段缺失" }
  ]
}
```

## 3. 枚举全集（verdict / participantType / 赛制）

**verdict**：官方文档列举 17 个但存在错误——`WRONG_ANSWER` 重复出现两次，且**漏列了实测存在的 `PRESENTATION_ERROR`**【文档/源码推断 + https://codeforces.com/apiHelp/objects#Submission 】【实测 2026-11-30】。

| 取值 | 文档 | 本次实测观测到 | 建议映射到 `Verdict` |
|---|---|---|---|
| `OK` | ✔ | ✔ 3379 次 | `AC` |
| `WRONG_ANSWER` | ✔ | ✔ 768 次 | `WA` |
| `PRESENTATION_ERROR` | ✘（文档遗漏） | ✔ 2 次 | `WA` |
| `PARTIAL` | ✔ | ✔ 838 次 | 按 `submitScore` 判定；无分数则 `UKE` |
| `COMPILATION_ERROR` | ✔ | ✔ 58 次 | `CE` |
| `RUNTIME_ERROR` | ✔ | ✔ 113 次 | `RE` |
| `TIME_LIMIT_EXCEEDED` | ✔ | ✔ 260 次 | `TLE` |
| `MEMORY_LIMIT_EXCEEDED` | ✔ | ✔ 22 次 | `MLE` |
| `IDLENESS_LIMIT_EXCEEDED` | ✔ | ✔ 4 次 | `TLE` |
| `CHALLENGED` | ✔ | ✔ 13 次 | `WA` |
| `SKIPPED` | ✔ | ✔ 62 次 | `NAC`（赛内跳过，非评判结果） |
| `TESTING` | ✔ | ✔ 1 次（recentStatus） | `UKE`，且**不可持久化为终态**，应视为"待定" |
| `REJECTED` | ✔ | ✔ 9 次（recentStatus） | `NAC`（judge 拒收，实测 `testset=TESTS, passedTestCount=0, timeConsumedMillis=0`） |
| `FAILED` | ✔ | ✘ | `UKE` |
| `SECURITY_VIOLATED` | ✔ | ✘ | `NAC` |
| `CRASHED` | ✔ | ✘ | `RE` |
| `INPUT_PREPARATION_CRASHED` | ✔ | ✘ | `UKE` |
| `SUBMITTED` | ✔ | ✘ | 视为"待定"，同 `TESTING` |

> 结论：守卫函数**不能**按"文档 17 项封闭枚举"断言，必须留 `string` 兜底分支；实测已证明文档枚举既不完整也不自洽。

**participantType**（实测分布）：`CONTESTANT`(4188) / `PRACTICE`(764) / `OUT_OF_COMPETITION`(477) / `VIRTUAL`(90)；文档另列 `MANAGER`（实测未出现）【文档 + https://codeforces.com/apiHelp/objects#Party 】【实测 2026-11-30】。

**gym 与正式赛的区分**（回答原始调研的待查项）：
- **`contestId >= 100000` 即 gym**，`problem.type` 与之无关【实测 2026-11-30】。
  - 证据 1：`contest.list?gym=true` 返回 2172 场，`id` 区间 `100001–106865`，无一 `<100000`；
  - 证据 2：`contest.list`（正式赛）2172 场，`id` 区间 `1–2293`，无一 `>=100000`；
  - 证据 3：`user.status` 的 gym 提交（如 `contestId: 103104`，题 `J "Similar Triangles"`）其 `problem.type` 仍为 `PROGRAMMING`。
- 正式赛事内部还需用 `contest.type ∈ {CF, IOI, ICPC}` 区分赛制（`contest.list` 才有该字段，`user.status` 不返回）【实测 2026-11-30】。
- 因此 `platform` 分流规则：`contestId >= 100000 → "CFGym"`，否则 `"Codeforces"`（与本项目 `Platform` 枚举已预留 `CFGym` 一致）。

## 4. 分页与增量终止

- **排序**：严格按 `id` **降序**（新→旧）。实测 5519 条 `id` 单调递减【实测 2026-11-30】。
- **`from` 语义**：1-based 偏移量（第 `from` 条开始）。`from=1` 为最新一条；`from=5519` 为该用户最旧一条（`id=7267`）；`from=5520`/`5521` 返回**空数组且 `status: OK`**，不报错【实测 2026-11-30】。
- **`count` 语义**：无硬上限。`count` 小于 1 报 `400 / "count: Field should be at least 1"`；`count` 大于实际条数时按实际返回。实测 `count=10000/10001/100000` 对 tourist 均返回 5519 条；对 `jiangly`，`count=10001` 返回 10001 条、`count=50000` 返回 11248 条（=其全部提交）【实测 2026-11-30】。
  - 注：社区流传的"`count` 上限 10000"**未在本日实测中被证实**；官方 `user.status` 文档也未规定上限【文档/源码推断 + https://codeforces.com/apiHelp/methods 】。
- **增量策略（明确答案）**：
  - 游标 = 本地已存 `max(submitId)`（`Submission.id`，全局自增，跨用户唯一）。
  - 请求：固定 `from=1&count=N`（N 取 500–1000 以控响应体积），逐页 `from += N`。
  - 终止条件：**遇到首条 `id <= 本地 max(submitId)` 即停**（不要用"页数固定"或"返回空数组"作为主终止条件，因为 `from` 是偏移量，期间有新提交会整体后移，会造成重复与漏读交错）。
  - 首次全量抓取：翻到返回空数组为止（`status: OK` + `result: []`）。
  - 同一秒内多次提交不会丢：`id` 严格单调，不依赖时间。

## 5. 反爬与稳定性

- **频率限制**：文档明确"API may be requested at most 1 time per two seconds"，超限返回 `status: "FAILED"` + `comment: "Call limit exceeded"`（HTTP 200 信封，非 429）【文档/源码推断 + https://codeforces.com/apiHelp 】。
- **实测未触发**：同一 IP 连续 12 次 `user.info`、连续 8 次 `user.status`（间隔 <100ms）全部 `200`，未出现 `Call limit exceeded`【实测 2026-11-30】。说明限流存在但阈值不严格，**不应据此放宽客户端节奏**。
- 前置 Cloudflare（`server: cloudflare`、`cf-ray`），API 路径本身未见 JS 挑战【实测 2026-11-30】。
- 数据实时性：新提交在 `user.status` 中立即可见（`from=1` 即最新），无批处理滞后【实测 2026-11-30】。
- 依赖风险：无第三方依赖，单一提供方。

## 6. 服务条款

- API 为官方公开接口，文档化、匿名可读，无使用条款声明页。`apiHelp` 仅约束调用频率【文档/源码推断 + https://codeforces.com/apiHelp 】。
- 需注意：API 响应头携带 `x-robots-tag: noai`【实测 2026-11-30】。该头语义针对 AI 抓取/训练；本项目为"用户自取自身数据 + BYOK 分析"，与爬虫训练场景不同，但**若涉及批量采集他人数据或模型训练，应另行评估**。此点属风险提示，非许可证结论。

## 7. 实测记录表

| 日期 | 请求 | 结果 | 登录态要求 |
|---|---|---|---|
| 2026-11-30 | `HEAD /api/user.status?handle=tourist&from=1&count=2` | `200`，`ACAO: *`，`x-robots-tag: noai` | 否 |
| 2026-11-30 | 同上 GET，`count=1/10/10000/10001/100000` | 全 `200`，条数 `1/10/5519/5519/5519` | 否 |
| 2026-11-30 | `count=0` | `400`，`FAILED / "count: Field should be at least 1"` | 否 |
| 2026-11-30 | `from=1/2/5518/5519/5520/5521&count=1` | `200`，`id=397765878/397764659/7331/7267/空/空` | 否 |
| 2026-11-30 | `handle=jiangly&count=10001` | `200`，**10001 条**（突破 10000 传闻） | 否 |
| 2026-11-30 | `handle=jiangly&count=50000` | `200`，11248 条（=全部） | 否 |
| 2026-11-30 | `handle=zzzz_not_exist_9999` | `400`，`FAILED / "handle: ... not found"`，**仍带 `ACAO: *`** | 否 |
| 2026-11-30 | `contest.list?gym=true` / `contest.list` | `200`，1,059,735 B / 413,801 B；`id` 区间 `100001–106865` / `1–2293` | 否 |
| 2026-11-30 | `contest.status?contestId=2279&from=1&count=10000` | `200`，7754 条 | 否 |
| 2026-11-30 | `problemset.recentStatus?count=1000` | `200`，1000 条，含 `TESTING`/`REJECTED` | 否 |
| 2026-11-30 | 连发 12×`user.info`、8×`user.status` | 全 `200`，未触发限流 | 否 |

---
---

## 落地要点（本平台专属）

1. **`count` 不存在 10000 上限**——社区流传的 10000 是误解。官方 `user.status` 文档本就不规定上限；实测 `count=10001` 返回 10001 条，`count=50000` 返回该用户全部 11248 条。
2. **gym 与正式赛的唯一判定依据是 `contestId >= 100000`**，与 `problem.type` 无关（后者只是题面类型，实测只有 `PROGRAMMING` / `QUESTION` 两种）。证据：gym 列表 2172 场全落在 `100001–106865`，正式赛 2172 场全落在 `1–2293`。
3. **`verdict` 不可封闭枚举**：官方文档把 `WRONG_ANSWER` 重复列了两次，且漏列实测存在的 `PRESENTATION_ERROR`；另外观测到文档未提的 `TESTING`（判题中）与 `REJECTED`。守卫必须保留 `string` 兜底。
4. **增量终止条件是"首条 `id <= 本地 max`"**，不是"页数用完"。`from` 越界时返回空数组且 `status: OK`（不报错），因此不能依赖错误码判断结束。
5. **限速按 1 次/2 秒实现**（官方文档口径）。本日 12 连发未触发 `Call limit exceeded`，但这不是安全阈值。
6. **错误响应同样带 `ACAO: *`**，前端可直接读 JSON 错误体（`{"status":"FAILED","comment":"..."}`），不必用网络异常兜底。

### 与 `Submission` 模型的映射注意

- `submitId` 已达 `3.9e8` 量级且持续增长，`SubmissionKey = [platform, submitId]` 的组合键是必要的。
- `submitTime` 为**秒**（`creationTimeSeconds`），与牛客毫秒级相差 1000 倍。
- `submitScore` 仅在 IOI 制有 `points`，多数提交为 `undefined`——不要把分数设为必填。
- `problem.maxScore` 本平台不提供，难度只有 `rating`（division 标签）。

### 剩余未闭合项

| 问题 | 状态 |
|---|---|
| `Call limit exceeded` 的实际触发阈值 | 未测（不建议压测） |

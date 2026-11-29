# AtCoder · 提交记录接口契约

> **verdict：✅ 可直连 —— 仅经第三方 kenkoooo；官方路径 ❌**
>
> 调研日期：2026-11-30（GMT+8）｜调研方式：`curl` 直连实测 + 真实浏览器（本机 Chromium）页面内探测 + 官方/第三方文档交叉验证
> 用途：判定"纯前端网页能否跨域直连"，产出可直接据此编写 TypeScript 守卫函数的字段级契约
>
> **标注约定**
> - 【实测 2026-11-30】= 当日真实请求观察到的行为，含状态码与响应片段。
> - 【文档/源码推断 + 链接】= 来自官方文档、第三方 API 文档或前端 bundle 的推断，未在当日复现。
> - 【未验证】= 无法证实，禁止据此编码。
>
> 索引：[总览](README.md) · [Codeforces](codeforces.md) · AtCoder · [QOJ](qoj.md) · [牛客](nowcoder.md)
>
> 本文不含实现代码。增量策略以"游标是什么、终止条件是什么"的文字描述给出。

---

先给**否定结论**：**官方 AtCoder 确实没有个人提交记录接口**，且情况比"没有 API"更严格——提交页面已对未登录用户关闭。证据链如下【实测 2026-11-30】：

1. `GET https://atcoder.jp/api`、`/api/v1`、`/docs` → **404**（站点无 API 命名空间）。
2. `api.atcoder.jp` DNS 可解析（`54.64.146.242`）但 **连接失败（curl code 000）**，无服务监听。
3. `GET https://atcoder.jp/contests/abc486/submissions`、`/contests/abc200/submissions`、`/contests/abc100/submissions` → **302 → `/login?continue=...`**。即"提交列表需登录"，连 HTML 抓取也要登录态（历史行为已变更）。
4. `GET https://atcoder.jp/users/tourist/history/json` → `200 application/json`，但**无 `ACAO`**，且内容仅 rating 历史，字段为 `IsRated/Place/OldRating/NewRating/Performance/ContestScreenName/ContestName/StartTime/EndTime/Division` 等，**不含任何提交记录**。
5. `robots.txt` 明确 `Disallow: /contests/*/submissions/`、`Disallow: /submissions/`、`Disallow: /users/*/history/`。
6. kenkoooo 官方文档自述为 "We **unofficially** provide API to get information about AtCoder"【文档/源码推断 + https://github.com/kenkoooo/AtCoderProblems/blob/master/doc/api.md 】。

## 1. 鉴权与 CORS

- **kenkoooo 无需任何凭证**，`user` 为公开用户名【实测 2026-11-30】。
- `GET /atcoder/atcoder-api/v3/user/submissions` 响应头【实测 2026-11-30】：

```
HTTP/2 200
content-type: application/json
access-control-allow-origin: *
x-cache: Miss from cloudfront
```

- **重要细节（易踩坑）**：`resources/*.json` 静态资源托管在 AmazonS3（`server: AmazonS3`），**不带 `Origin` 请求头时不返回 `ACAO`**；带 `Origin` 才回 `access-control-allow-origin: *`【实测 2026-11-30】。浏览器同源策略下请求必带 `Origin`，因此前端可用；但**任何以 curl/Node 复现的验证必须显式加 `-H "Origin: ..."`**，否则会误判为不可跨域。
- 无预检：`GET` + query 参数为简单请求。

## 2. 端点与响应契约

| 用途 | 端点模板 |
|---|---|
| 单用户提交（主接口） | `GET https://kenkoooo.com/atcoder/atcoder-api/v3/user/submissions?user={id}&from_second={unix_sec}` |
| 全局提交流 | `GET https://kenkoooo.com/atcoder/atcoder-api/v3/from/{unix_sec}` |
| 比赛元数据 | `GET https://kenkoooo.com/atcoder/resources/contests.json` |
| 题目元数据 | `GET https://kenkoooo.com/atcoder/resources/problems.json` |
| 题目难度（估计值） | `GET https://kenkoooo.com/atcoder/resources/problem-models.json` |

主接口返回**裸数组**（无信封），元素字段契约：

| 字段 | 类型 | 可空 | 进入领域模型 | 说明 / 校验要点 |
|---|---|---|---|---|
| `id` | `number` | 否 | ✅ `submitId` | AtCoder 全局提交 id |
| `epoch_second` | `number`（unix 秒） | 否 | ✅ `submitTime`（×1000） | 增量游标；**同秒可能多条**，计数器需按 `id` 去重 |
| `problem_id` | `string` | 否 | ✅ `problem.id` | 形如 `"arc168_b"`；与 `resources/problems.json` 的 `id` 对齐 |
| `contest_id` | `string` | 否 | ✅ `submitContest` | 形如 `"arc168"`；与 `contests.json` 的 `id` 对齐 |
| `user_id` | `string` | 否 | ❌ | |
| `language` | `string` | 否 | ❌（可用作扩展） | 展示串，如 `"C++ 20 (gcc 12.2)"` |
| `point` | `number`（浮点） | 否 | ✅ `submitScore` | CE 时为 `0.0`（实测），**不是 null** |
| `length` | `number` | 否 | ❌ | 源码字节数 |
| `result` | `string` 枚举，见 2.3 | 否 | ✅ `submitStatus` | |
| `execution_time` | `number \| null` | **是** | ❌ | 实测 CE 记录为 `null`；500 条中 5 条为 null |

真实响应样例（数组截断至 2 条）【实测 2026-11-30】：

```json
[
  {
    "id": 47756828, "epoch_second": 1700395431,
    "problem_id": "arc168_b", "contest_id": "arc168", "user_id": "tourist",
    "language": "C++ 20 (gcc 12.2)", "point": 400.0, "length": 708,
    "result": "AC", "execution_time": 30
  },
  {
    "id": 47758038, "epoch_second": 1700395873,
    "problem_id": "arc168_d", "contest_id": "arc168", "user_id": "tourist",
    "language": "C++ 20 (gcc 12.2)", "point": 700.0, "length": 1186,
    "result": "AC", "execution_time": 207
  }
]
```

CE 记录形态（`execution_time` 为 null 的实证）【实测 2026-11-30】：

```json
{"id":904785,"epoch_second":1475323876,"problem_id":"agc005_a","contest_id":"agc005",
 "user_id":"tourist","language":"C++14 (GCC 5.4.1)","point":0.0,"length":346,
 "result":"CE","execution_time":null}
```

元数据资源结构（用于 `Problem.name` / `difficulty` / `submitContest`）【实测 2026-11-30】：

| 资源 | 条目数 | 体积 | 字段 |
|---|---|---|---|
| `contests.json` | 6742 | 1,070,590 B | `id`(string), `start_epoch_second`(number), `duration_second`(number), `title`(string), `rate_change`(string) |
| `problems.json` | 10034 | 1,262,915 B | `id`, `contest_id`, `problem_index`, `name`, `title` |
| `problem-models.json` | 5240（**对象，键为 `problem_id`**） | 1,176,987 B | `slope`, `intercept`, `variance`, `difficulty`(number, 可能缺失), `discrimination`, `irt_loglikelihood`, `irt_users`, `is_experimental` |

> `problem-models.json` 是**字典而非数组**，且并非所有题都有 `difficulty`（5240 键 < 10034 题）；`difficulty` 是 IRT 估计值（可为负数，如 `abc138_a → -848`），映射到 `problem.difficulty` 时应保留原值并允许 `null`【实测 2026-11-30】。

## 3. 枚举全集（result）

**实测观测到 7 个**：`AC`、`WA`、`TLE`、`CE`、`RE`、`MLE`、`WJ`
（4000 条全局流采样分布：AC 2585 / WA 842 / RE 260 / CE 165 / TLE 133 / MLE 14 / WJ 1）【实测 2026-11-30】

**AtCoder 评判状态全集**（含本日未观测到的低频值）【文档/源码推断：AtCoder 提交列表状态定义 + kenkoooo 数据同源】：`AC`, `WA`, `TLE`, `MLE`, `RE`, `CE`, `QLE`(输出超限), `OLE`(输出过长), `IE`(内部错误), `WJ`(审阅中), `WR`(等待重判), `Judging`。

| 取值 | 本次实测 | 建议映射到 `Verdict` |
|---|---|---|
| `AC` | ✔ | `AC` |
| `WA` | ✔ | `WA` |
| `TLE` | ✔ | `TLE` |
| `MLE` | ✔ | `MLE` |
| `RE` | ✔ | `RE` |
| `CE` | ✔ | `CE` |
| `QLE` / `OLE` | ✘ | `OLE` |
| `WJ` / `WR` / `Judging` | `WJ` ✔（1 条） | `UKE`，且**非终态**，应视为"待定"并允许后续刷新覆盖 |
| `IE` | ✘ | `UKE` |

> 守卫建议：`result` 按 `string` 收，未知值 → `UKE` 并保留原串。

## 4. 分页与增量终止

- **排序**：按 `epoch_second` **升序**（旧→新），同秒内按 `id` 升序【实测 2026-11-30：1638 条全量拉取，`epoch_second` 与 `id` 均单调不降】。
- **`from_second` 语义：包含边界（`>=`）**。原始调研的待查项，实测判定如下【实测 2026-11-30】：
  - `from_second=1700395431`（恰为某条记录的秒）→ 返回 319 条，**含**该条（`id=47756828`）；
  - `from_second=1700395432`（+1）→ 返回 318 条，**不含**该条。
  - 即语义为 `epoch_second >= from_second`，**不是严格大于**。
- **单次上限 500 条**：`from_second=0` 对 tourist 返回恰好 **500** 条（其真实总量 1638）【实测 2026-11-30】；文档亦写 "up to 500 submissions after the specified time"【文档/源码推断 + 同 api.md 】。
- **增量策略（明确答案）**：
  - 游标 = 本地 `max(epoch_second)`。
  - 请求：`from_second=游标`（含边界 → 至少重取 1 条重复记录），按 `id` 去重；若追求零重复可传 `游标+1`，但会漏掉同一秒内的兄弟提交，**不推荐**。
  - 终止条件：单页返回条数 **< 500**，或本页去重后**无新增** `id`。
  - 实测验证：`from_second=0` 起连续翻页 4 页得 1638 条唯一记录，第 5 页返回 1 条（边界重取）且 0 新增 → 正确终止【实测 2026-11-30】。

## 5. 反爬与稳定性

- **数据滞后（实测）**：以 `now` 为基准请求 `/v3/from/{now-600}`，最新记录与当前时刻相差 **99s → 221s**，且在 120 秒观察窗口内"最新 `epoch_second` 固定不变（1795983325）"【实测 2026-11-30】。这说明后端存在分钟级批处理周期（约 2–4 分钟一轮），**不适合"提交后立即刷新"的场景**。
- **无频率限制证据**：连续 8 次 `/v3/user/ac_rank` 全部 `200`【实测 2026-11-30】。文档仅要求"每次访问之间 sleep > 1 秒"【文档/源码推断 + 同 api.md 】。
- **第三方依赖风险（高）**：数据全部来自 kenkoooo（单人维护的开源项目），文档自述"**We sometimes deprecate old APIs and replace them with new ones**"，并已废弃 `/atcoder-api/v2/user_info`、`/atcoder-api/info/*`、`/atcoder-api/results` 等【文档/源码推断 + 同 api.md 】。前端应把 `baseURL` 与版本号集中配置，并实现端点失效降级。
- 边缘：CloudFront 缓存（`x-cache: Miss from cloudfront`），偶发缓存命中可能返回略旧数据【实测 2026-11-30】。

## 6. 服务条款

- kenkoooo 非官方 API，使用约束仅为文档中的两条**礼貌性要求**：① "Please don't hit API so often. Please sleep for more than 1 second between accesses."；② 关注仓库变更以免端点废弃【文档/源码推断 + https://github.com/kenkoooo/AtCoderProblems/blob/master/doc/api.md 】。**无书面许可证条款**（仓库代码另有其许可证，数据版权归 AtCoder）。
- AtCoder 官方立场：`robots.txt` 禁止抓取 `/contests/*/submissions/`、`/submissions/`、`/users/*/history/`【实测 2026-11-30】；提交页对未登录用户 302 到登录页，属技术性访问控制。**经 kenkoooo 间接获取不违反上述技术控制，但数据再分发应谨慎。**

## 7. 实测记录表

| 日期 | 请求 | 结果 | 登录态要求 |
|---|---|---|---|
| 2026-11-30 | `GET /v3/user/submissions?user=tourist&from_second=1700000000` | `200`，319 条，`ACAO: *` | 否 |
| 2026-11-30 | `from_second=1700395431` | `200`，319 条，**含**该秒记录 | 否 |
| 2026-11-30 | `from_second=1700395432` | `200`，318 条，**不含** | 否 |
| 2026-11-30 | `from_second=0`（tourist） | `200`，**恰好 500 条**（上限） | 否 |
| 2026-11-30 | 游标翻页至耗尽 | 4 页共 **1638 条唯一**，第 5 页 0 新增 | 否 |
| 2026-11-30 | `accepted_only=true` 附加参数 | **被忽略**（仍返回 RE/WA/CE/TLE 混合），v3 不支持该过滤 | 否 |
| 2026-11-30 | `GET /v3/from/{now-600}` | `200`，5 条，最新滞后 318s | 否 |
| 2026-11-30 | `GET /v3/from/{now-21600}` | `200`，**1000 条**（全局流上限 1000） | 否 |
| 2026-11-30 | 3 次滞后采样（间隔 60s） | 最新 `epoch_second` 恒为 1795983325，滞后 99→221s | 否 |
| 2026-11-30 | `HEAD resources/contests.json`（无 Origin） | `200`，**无 ACAO**（S3） | 否 |
| 2026-11-30 | 同上（带 `Origin`） | `200`，**`ACAO: *`** | 否 |
| 2026-11-30 | `resources/contests.json` / `problems.json` / `problem-models.json` | `200`，6742 / 10034 / 5240 条 | 否 |
| 2026-11-30 | 连发 8×`/v3/user/ac_rank` | 全 `200`，未限流 | 否 |
| 2026-11-30 | `atcoder.jp/api`、`/api/v1`、`/docs` | `404` | 否 |
| 2026-11-30 | `api.atcoder.jp` | 连接失败（code 000） | 否 |
| 2026-11-30 | `atcoder.jp/contests/{abc486,abc200,abc100}/submissions` | **302 → /login** | **是** |
| 2026-11-30 | `atcoder.jp/users/tourist/history/json` | `200` JSON，**无 ACAO**，仅 rating 历史 | 否 |
| 2026-11-30 | `atcoder.jp/robots.txt` | 禁止 `/contests/*/submissions/` 等 | — |

---
---

## 落地要点（本平台专属）

1. **官方路径已确认不可行，且比"没有 API"更严格**：`atcoder.jp/api` 为 `404`、`api.atcoder.jp` 无服务；`/contests/*/submissions` 对未登录用户 **302 到登录页**（连 HTML 都抓不到）；`robots.txt` 明确禁止 `/contests/*/submissions/`。因此不存在"官网兜底方案"。
2. **`from_second` 语义是含边界（`>=`），不是严格大于**：用某条记录的秒值查询会**包含**该条，+1 则不包含。增量时必须按 `id` 去重，不能假设"传上次的最大秒值就只拿到新的"。
3. **单页上限 500 条、升序**。用户提交数超过 500 时要靠游标推进，且同一秒内可能有多条记录。
4. **数据滞后实测 99–221 秒**，且 120 秒观察窗口内"最新记录"不动 → 后端是分钟级批处理。UI 上应展示"数据可能有数分钟延迟"，而不是当作实时。
5. **`resources/*.json` 由 S3 提供，必须带 `Origin` 头才回 `ACAO: *`**。用 `curl -I` 验证会误判为"不可跨域"——这是排查时最常见的假阴性。
6. **单点依赖风险**：kenkoooo 是社区维护的第三方服务。必须把"端点失效 / 长期不更新"当作常态设计降级（展示缓存数据 + 明确提示），而不是当作异常。

### 与 `Submission` 模型的映射注意

- `submitId` 量级 < 2^31，与 Codeforces 不同数量级，跨平台不可比。
- `submitTime` 为**秒**（`epoch_second`）。
- `submitScore` 的 `point` 恒有值（不像 CF 可能缺失），但 **CE 记录为 `0.0`，这是"零分"而不是"未知"**。
- `problem.difficulty` 需另取 `problem-models.json`（字段 `difficulty`，可为 `null`）。

### 剩余未闭合项

| 问题 | 状态 |
|---|---|
| kenkoooo 的限流阈值与长期可用性 | 未知；只能靠降级设计兜底 |
| 官方是否曾有计划中的 API | 已确认当前不存在（`404` / 无子域） |

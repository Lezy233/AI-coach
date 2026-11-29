# QOJ · 提交记录接口契约

> **verdict：❌ 页面内直连不可行 / ✅ 扩展内 DOM 抓取可行**
>
> 调研日期：2026-11-30（GMT+8）｜调研方式：`curl` 直连实测 + 真实浏览器（本机 Chromium）页面内探测 + 官方/第三方文档交叉验证
> 用途：判定"纯前端网页能否跨域直连"，产出可直接据此编写 TypeScript 守卫函数的字段级契约
>
> **标注约定**
> - 【实测 2026-11-30】= 当日真实请求观察到的行为，含状态码与响应片段。
> - 【文档/源码推断 + 链接】= 来自官方文档、第三方 API 文档或前端 bundle 的推断，未在当日复现。
> - 【未验证】= 无法证实，禁止据此编码。
>
> 索引：[总览](README.md) · [Codeforces](codeforces.md) · [AtCoder](atcoder.md) · QOJ · [牛客](nowcoder.md)
>
> 本文不含实现代码。增量策略以"游标是什么、终止条件是什么"的文字描述给出。

---

> 本文基于登录态（账号 `Lezy233`）完成实测，原先的三处"未验证"全部闭合，且**推翻了原始调研中的一个核心假设**：QOJ 的 `/api/*` 不是 Codeforces 兼容接口，而是 **ICPC Contest API（CCS 规范）**，其中**不存在任何用户维度的提交记录端点**。
>
> 结论分三层：
> 1. `/api/user.status` **不存在**（登录后返回 `404 Endpoint not found.`）——"接口集与 Codeforces 兼容"这一假设**证伪**。
> 2. 唯一存在的 API 是赛事数据 API，个人提交**只能读 HTML 页面**，而 HTML 页又受 Cloudflare 挑战保护。
> 3. 页面内 fetch 依旧不可行（预检 `404`），但**扩展内 DOM 抓取完全可行且契约清晰**。

## 1. 鉴权与 CORS

**（1）API 的真实身份：ICPC Contest API 2026-01 版**【实测 2026-11-30】

登录态下 `GET /api` 返回服务自述：

```json
{"version":"2026-01","version_url":"https://ccs-specs.icpc.io/2026-01/contest_api","provider":{"name":"QOJ"}}
```

该 `version_url` 指向 ICPC 官方的 Contest API 规范（Contest Control System 生态，供 RES/裁判工具/榜单系统对接）。这解释了 `WWW-Authenticate` 的 realm 名 `"QOJ Contest API"`：它是**赛事数据交换接口**，设计目标是"把某场比赛的题目、队伍、提交交给外部榜单工具"，而不是"导出某个用户的训练档案"。

**（2）两条并行鉴权通道**【实测 2026-11-30】

| 通道 | 现象 | 能力边界 |
|---|---|---|
| 无凭证 | 所有 `/api/*` → `401` + `WWW-Authenticate: Basic realm="QOJ Contest API"` + `ACAO: *` | 什么都读不到 |
| HTTP Basic（用户名 + ?） | 错误凭证 → `401`，正文 `{"code":401,"message":"Authentication required."}`；**只带用户名时**消息变为 `"Use your QOJ username and API key for Basic authentication."` | 第二个分量为 API key |
| 浏览器会话（`__Host-UOJSESSID`） | `401` 消失，改为按端点返回 `200` / `403` / `404` | 普通用户可读赛事元数据，**不可读提交** |

会话通道这一条是本日新增的关键：它让"401 兜底导致无法区分路由"这个死结被绕开了——带着会话再请求，路由层的真实响应就暴露出来了。

**（3）API key 的获取位置：站内不存在自助入口**【实测 2026-11-30】

登录后逐一核查了账号设置的四个分页：

| 路径 | 结果 |
|---|---|
| `/user/modify-profile/{user}/main` | `200`，仅昵称/组织/可见性/rating/类别/语言/头像 |
| `/user/modify-profile/{user}/security` | `200`，仅"改密码 + 改邮箱"、"性别"、"代码可见性"、"ICPC 训练模式"、"签名/实名" |
| `/user/modify-profile/{user}/two-factor` | `200`，仅二次验证方式 |
| `/user/modify-profile/{user}/sessions` | `200`，仅会话管理 |

另外 16 个候选路径全部 `404`：`/user/api`、`/user/api-key`、`/user/apikey`、`/api-key`、`/apikey`、`/user/token`、`/user/tokens`、`/user/modify-profile/{user}/api`、`/user/modify-profile/{user}/api-key`、`/help`、`/faq`（页脚 Help 指向它，`404`）、`/user/manage`、`/user/oauth`、`/oauth`、`/user/apps`、`/user/application`。

→ **普通用户无从获取 API key**。合理推断：该 API 面向 ICPC 赛事管理员/裁判系统发放（需赛事级授权），而非面向选手。**【文档/源码推断】**（依据：realm 名 + 规范用途 + 站内无任何自助入口）。**不得据此假设"key 等于账号密码"——本日无法证实，任何基于该假设的实现都是赌博。**

**（4）CORS：GET 报 `ACAO: *`，但预检必失败**【实测 2026-11-30】

```
OPTIONS /api/contests
  Origin: https://example.com
  Access-Control-Request-Method: GET
  Access-Control-Request-Headers: authorization
→ HTTP/2 404 ，且不带 access-control-allow-origin / allow-headers / allow-methods
```

`Authorization` 属非简单请求头，浏览器必先发该预检；预检 `404` 且无 CORS 头 → **页面内带 Basic 凭证的 fetch 必然失败，与 key 是否正确无关**。`/api/user.status` 的预检同样 `404`。

## 2. 端点与响应契约（API 层）

登录态下逐个探测的结果（**401 消失后，`404 Endpoint not found.` 才是"端点不存在"的可靠证据**）【实测 2026-11-30】：

| 端点 | 状态 | 含义 / 是否可用 |
|---|---|---|
| `GET /api` | `200` | 规范版本自述 |
| `GET /api/contests` | `200` | 全部比赛列表（4104 条） |
| `GET /api/contests/{id}` | `200` | 单场比赛 |
| `GET /api/contests/{id}/problems` | `200` | 题目列表 |
| `GET /api/contests/{id}/teams` | `200` | 参赛者/队伍 |
| `GET /api/contests/{id}/persons` | `200`（`[]`） | QOJ 未实现 |
| `GET /api/contests/{id}/organizations` | `200`（`[]`） | 未实现 |
| `GET /api/contests/{id}/groups` | `200`（`[]`） | 未实现 |
| `GET /api/contests/{id}/submissions` | **`403 Access denied.`** | **需裁判/管理权限** |
| `GET /api/contests/{id}/judgements` | **`403 Access denied.`** | 同上 |
| `GET /api/contests/{id}/runs` | **`403 Access denied.`** | 同上 |
| `GET /api/contests/{id}/languages` | **`403 Access denied.`** | 同上 |
| `GET /api/contests/{id}/awards` | **`403 Access denied.`** | 同上 |
| `GET /api/contests/{id}/scoreboard` | **`403 Contest result access required.`** | 需"比赛结果"权限 |
| `GET /api/contests/{id}/event-feed` | **`403 Contest result access required.`** | 同上 |
| `GET /api/user.status` | **`404 Endpoint not found.`** | **不存在（CF 兼容假设证伪）** |
| `GET /api/user.info`、`/api/contest.list`、`/api/problems`、`/api/submissions`、`/api/status`、`/api/users`、`/api/me`、`/api/user/{name}/submissions` | `404` | 均不存在 |

**这是本文最重要的结论**：QOJ 的 API **没有任何按用户查询提交记录的端点**。`/submissions`、`/judgements` 这类唯一含提交数据的资源被锁在裁判权限后，普通账号 `403`。因此即使解决了 Basic 凭证与预检问题，**也拿不到用户提交记录**。

已确认字段（仅赛事元数据，**均不进入本项目的 `Submission` 模型**）【实测 2026-11-30】：

| 集合 | 字段 | 类型 | 可空 | 说明 |
|---|---|---|---|---|
| `/api/contests[]` | `id` | `string`（数字串，如 `"4"`） | 否 | **字符串**，非 number |
| | `name` / `formal_name` | `string` | 否 | 实测两者相同 |
| | `start_time` | `string`（ISO 8601 带偏移） | 否 | **不可用于时间计算**：大量比赛为占位值 `1899-01-01T00:00:00+08:05` |
| | `duration` | `string`（`"5:00:00.000"`） | 否 | 时长，非 ISO |
| | `scoreboard_type` | `string`（`"pass-fail"`） | 否 | 计分制 |
| | `scoreboard_freeze_duration` | `string` | 否 | 封榜时长 |
| | `penalty_time` | `string`（`"0:20:00.000"`） | 否 | 罚时 |
| `/api/contests/{id}/problems[]` | `id` | `string` | 否 | |
| | `label` | `string`（`"A"`） | 否 | 题号 |
| | `name` | `string` | 否 | 题名 |
| | `ordinal` | `number` | 否 | 排序 |
| | `max_score` | `number` | 否 | 满分 |
| | `test_data_count` | `number` | 否 | 测试点数 |
| | `time_limit` | `number` | 否 | 秒 |
| `/api/contests/{id}/teams[]` | `id` | `string` | 否 | 常规赛为**用户名**（`"Acpexia"`），ICPC 赛为哈希式队 id（`"qoj-369cdc…"`） |
| | `name` / `label` | `string` | 否 | |
| | `group_ids` | `string[]` | 否 | |
| | `organization_id` | `string \| null` | **是** | 实测 `null` |

真实响应样例（截断）【实测 2026-11-30】：

```json
// GET /api
{"version":"2026-01","version_url":"https://ccs-specs.icpc.io/2026-01/contest_api","provider":{"name":"QOJ"}}

// GET /api/contests  （4104 条，此处截取首条）
[{"id":"4","name":"Petrozavodsk Summer 2017. Day 5. Moscow IPT Contest",
  "formal_name":"Petrozavodsk Summer 2017. Day 5. Moscow IPT Contest",
  "start_time":"1899-01-01T00:00:00+08:05","duration":"5:00:00.000",
  "scoreboard_type":"pass-fail","scoreboard_freeze_duration":"1:00:00.000","penalty_time":"0:20:00.000"}]

// GET /api/contests/4/problems  （截取首条）
[{"id":"445","label":"A","name":"A Place For My Head","ordinal":0,"max_score":100,
  "test_data_count":128,"time_limit":2,…}]

// GET /api/contests/4/teams  （截取首条）
[{"id":"Acpexia","name":"Acpexia","label":"Acpexia","group_ids":[],"organization_id":null}]

// GET /api/contests/4/submissions
{"code":403,"message":"Access denied."}

// GET /api/user.status?handle=Lezy233   （登录态）
{"code":404,"message":"Endpoint not found."}
```

## 3. 分页与增量终止

- **API 层：无解。** 没有用户维度端点，`/api/contests/{id}/submissions` 恒 `403`，不存在"游标"可言。
- **HTML 层：可行**，见 3.6。`page` 从 1 递增，**固定 10 条/页**，`id` 严格降序。

## 4. 反爬与稳定性

- **HTML 页面被 Cloudflare 挑战保护**：`curl` 请求 `/`、`/help`、`/apihelp`、`/submissions` 一律 `403` + `cf-mitigated: challenge`（`Just a moment...`）。**更严格的是**：即使在真实浏览器里，用 `credentials:"omit"` 发起同源 fetch 访问 `/submissions` 同样得到 `403`——说明放行依据是 `cf_clearance` cookie，而非 UA 或 IP【实测 2026-11-30】。
- **`/api/*` 不触发 JS 挑战**（直接返回 JSON `401`），但 `GET /api` 偶发触发（同一次调研中一次 `403 challenge`、一次 `200`）——CF 策略在该路径上不稳定【实测 2026-11-30】。
- 每次响应下发 `__Host-UOJSESSID`（UOJ 系 PHP 会话），`cache-control: private, no-store`、`expires: 1981`【实测 2026-11-30】。
- 频率限制：**未知**【未验证】。本次调研未观察到限流（约 60 次请求，多为页面内 fetch）。
- 版本指纹：页脚 `QOJ 4.5.50 (2019-2026)`【实测 2026-11-30】——可作为契约漂移的监测点。

## 5. 服务条款

- 站内**无公开 API 文档页**：`/api` 只返回规范版本号（机器可读），`/faq`、`/help`、`/apidoc`、`/apihelp` 全部 `404`【实测 2026-11-30】。
- 未检索到明确的"禁止程序化访问"条款，也**未找到任何授权声明**。CCS 规范本身是 ICPC 公开规范（`ccs-specs.icpc.io`），但**规范公开 ≠ QOJ 授权第三方抓取**。
- 合规建议：QOJ 通道应限定"仅抓取当前登录用户本人的提交页"，并在 UI 明示"数据来自本地浏览器会话，不上传服务器"。

## 6. HTML 提交页契约（实际可用通道）

**端点**（浏览器内同源，无需构造跨域）：

```
GET https://qoj.ac/submissions?submitter={handle}&page={n}
```

- `submitter` 为**精确用户名**；页面上的 "My Submissions" 链接即 `/submissions?submitter=Lezy233`【实测 2026-11-30】。
- `page` 1-based，**固定 10 条/页**。`per_page`、`page_size`、`count` 三个参数均被忽略（实测仍返回 10 条）【实测 2026-11-30】。
- **越界钳制（必须处理）**：`page` 超过末页时不返回空表，而是**重复返回末页**。实测 `page=3`、`page=4`、`page=99` 三者返回完全相同的 7 条（`#397024 … #396910`）。→ **终止条件不能依赖"空页"**。
- 该页面是服务端渲染表格，**无 XHR / 无 JSON 孪生端点**（`performance.getEntriesByType("resource")` 中无任何 `json` 请求）【实测 2026-11-30】。

**行级 DOM 契约**【实测 2026-11-30，基于真实 HTML】：

```html
<tr>
  <td><a href="/submission/720252">#720252</a></td>
  <td><a href="/contest/1821/problem/9545">#9545. Magical Set</a></td>
  <td><a class="uoj-username" href="//qoj.ac/user/profile/Lezy233" style="color:rgb(55, 205, 155)">Lezy233</a></td>
  <td><a href="/submission/720252" class="uoj-score" data-full="100.000000" data-score="100.000000" style="color: rgb(0, 204, 0);">AC ✓</a></td>
  <td>18ms</td><td>4456kb</td><td><a href="/submission/720252">C++20</a></td><td>7.6kb</td>
  <td><small><time class="uoj-time" datetime="2024-11-07T11:25:13+08:00" data-fmt="datetime"
        title="Server Time: 2024-11-07 11:25:13 (UTC+8)">2024-11-07 11:25:13</time></small></td>
</tr>
```

| 位置 | 选择器 | 字段 | 类型 | 可空 | 进入 `Submission` 模型 |
|---|---|---|---|---|---|
| `td[1]` | `a[href^="/submission/"]` | `submitId` | `number`（由 `textContent` 去 `#` 后解析） | 否 | ✅ `submitId` |
| `td[2]` | `a[href*="/problem/"]` | 题名 + `problemId` + `contestId` | `string` → `{cid,pid}`（从 `href` 正则 `/contest/(\d+)/problem/(\d+)/` 提取） | 否 | ✅ `problem.id` / `problem.name` / `contest.id` |
| `td[2].textContent` | — | `problem.name` | `string`（形如 `#9545. Magical Set`，需剥离前缀 `#{pid}. `） | 否 | ✅ `problem.name` |
| `td[4]` | `.uoj-score` | `data-score` | `string`（小数串，如 `"55.000000"`） | **是** | ✅ `submitScore`（`Number()` 后） |
| `td[4]` | `.uoj-score` | `data-full` | `string` | **是** | ✅ `problem.maxScore`（判断是否满分） |
| `td[4].textContent` | — | `verdictText` | `string` | 否 | ✅ `submitStatus`（见 3.7 映射表） |
| `td[5]` | — | `timeConsumed` | `string`（`"18ms"`，CE 为 `"/"`） | 否（但可能非数字） | 可选 |
| `td[6]` | — | `memoryConsumed` | `string`（`"4456kb"`） | 否（CE 为 `"/"`） | 可选 |
| `td[7]` | — | `language` | `string`（`"C++20"`、`"Python 3 (CPython 3.13)"`） | 否 | 可选 |
| `td[9] time` | `time[datetime]` | `submitTime` | `string`（**ISO 8601 带 `+08:00`**） | 否 | ✅ `submitTime`（`Date.parse` 直接可用） |

**字段级注意点**：

1. `data-score` / `data-full` **可为空**：`WA`/`RE`/`TL` 有值（`0` / `100.000000`），但 `Compile Error` 与 `AC, TL` 两个属性均为 `null`。守卫必须写成 `string | null`，`Number(null) === 0` 会成为陷阱。
2. **满分不是恒为 100**：实测 `data-full` 出现 `10`、`25`、`110`、`999`。判断 AC 不能用 `score === 100`，只能用 `verdictText` 前缀或 `score === full`。
3. `timeConsumed` / `memoryConsumed` 在编译错误行是字符串 `"/"`，**不能直接 `parseInt`**。
4. 题名与题号**在列表行内直接可得**，无需第二次请求（优于牛客与 kenkoooo）。

## 7. 结果文本枚举（verdict）

**无数字枚举，文本本身也不规整**。在 15 页（约 150 条）全局提交中观测到 17 种不同文本【实测 2026-11-30】：

| `td[4]` 文本 | 观测次数 | `data-score` / `data-full` | 建议映射 |
|---|---|---|---|
| `AC ✓` | 50 | `100.000000` / `100.000000` | `AC` |
| `100 ✓`、`110 ✓`、`10 ✓` | 9 / 4 / 1 | `score === full` | `AC`（满分制非 100） |
| `WA` | 54 | `0` / `100.000000` | `WA` |
| `RE` | 6 | `0` / `100.000000` | `RE` |
| `TL` | 2 | `0` / `100.000000` | `TLE` |
| `Compile Error` | 1 | `null` / `null` | `CE` |
| `AC, TL` | 1 | `null` / `null` | `AC`（多测试点混合，整体通过） |
| `0` | 10 | `0.000000` / 多种 | `WA`（部分分 0） |
| `55`、`88`、`36`、`35`、`28`、`11`、`6` | 12 | 与文本同值 / `100.000000` | `WA`（部分分，**不可丢分数**） |

**推荐判定顺序**（守卫逻辑，非实现代码）：先看文本是否以 `AC` 开头 → 再看是否为纯数字（部分分）→ 再按关键字匹配 `Compile Error` / `TL` / `RE` / `WA` → 全部不中回落 `UKE`。

## 8. 实测记录表

| 日期 | 请求 | 结果 | 登录态要求 |
|---|---|---|---|
| 2026-11-30 | `GET /api`（会话） | `200`，`{"version":"2026-01",…,"provider":{"name":"QOJ"}}` | 是 |
| 2026-11-30 | `GET /api/contests`（会话） | `200`，**4104 条** | 是 |
| 2026-11-30 | `GET /api/contests/4`、`/problems`、`/teams` | `200`（题目 1647 B / 队伍 9392 B） | 是 |
| 2026-11-30 | `GET /api/contests/{4,4934}/persons`、`/organizations`、`/groups` | `200`，`[]` | 是 |
| 2026-11-30 | `GET /api/contests/{4,4934}/submissions`、`/judgements`、`/runs`、`/languages`、`/awards` | **`403 Access denied.`** | 是（普通账号） |
| 2026-11-30 | `GET /api/contests/{4,4934}/scoreboard`、`/event-feed` | **`403 Contest result access required.`** | 是 |
| 2026-11-30 | `GET /api/user.status?handle=Lezy233`（会话，带 `from`/`count` 与不带） | **`404 Endpoint not found.`** | 是 |
| 2026-11-30 | `GET /api/user.info`、`/api/contest.list`、`/api/problems`、`/api/submissions`、`/api/me`、`/api/user/{name}/submissions` | 全部 `404` | 是 |
| 2026-11-30 | 匿名 `curl /api/contests`、`/api/contests/4/{problems,teams,submissions}` | 全 `401` + `ACAO: *` + `WWW-Authenticate: Basic realm="QOJ Contest API"` | 否 |
| 2026-11-30 | `curl -u "Lezy233:definitely-wrong-key"` / `-u "Lezy233:"` | 均 `401` | 否 |
| 2026-11-30 | `OPTIONS /api/contests`（含预检头） | **`404`，无任何 CORS 头** | 否 |
| 2026-11-30 | `/user/modify-profile/{user}/{main,security,two-factor,sessions}` | 全 `200`，**均无 API key 区** | **是** |
| 2026-11-30 | `/user/api`、`/api-key`、`/user/token`、`/faq`、`/help` 等 16 路径 | 全 `404` | 是 |
| 2026-11-30 | `GET /submissions?submitter=Lezy233`（会话） | `200` HTML，3 页 → **41 条**（10/10/7） | 是 |
| 2026-11-30 | 同上 `page=3` / `page=4` / `page=99` | 三者返回**同一批 7 条**（越界钳制） | 是 |
| 2026-11-30 | 同上 `per_page=50` / `page_size=50` / `count=50` | 均仍返回 10 条（参数被忽略） | 是 |
| 2026-11-30 | 全局 `/submissions` 第 1–15 页 | `200`，采集到 17 种结果文本 | 是 |
| 2026-11-30 | 浏览器 `fetch("/submissions", {credentials:"omit"})` | **`403`**（CF 挑战，缺 `cf_clearance`） | — |
| 2026-11-30 | `curl` 带浏览器 UA + `Origin` 访问 `/submissions` | `403` + `cf-mitigated: challenge` | 否 |

## 9. 可行路径（供决策，非实现）

1. **扩展内 DOM 抓取（推荐，已验证可行）**：content script 在 `qoj.ac` 源内读 `/submissions?submitter={handle}&page={n}` 的表格 DOM。同源、无 CORS、自动继承 `cf_clearance` 与登录态。**这是本日唯一被证实的通道。**
2. **扩展 background fetch**：MV3 `host_permissions` 可绕过 CORS 拿 HTML 字符串，但**拿不到 `cf_clearance`**（它是 `Set-Cookie` 的 HttpOnly+Secure 属性，需 `credentials:"include"` 且 Chrome 对 third-party cookie 有限制），实测同源无 cookie 时 `403`。**风险高，不作为首选。**
3. **API 直连**：❌。且即便拿到 key，也**没有用户提交端点**——不是"难"，是"没有这条路"。

---
---

## 落地要点（本平台专属）

1. **API 路线彻底关闭，不要再投入 key 相关工作量**。三个独立原因，任何一个都足以否决：
   - `/api` 是 **ICPC Contest API**，**不存在用户维度提交端点**（`/api/user.status` → `404 Endpoint not found.`）；
   - 唯一含提交的 `/api/contests/{id}/submissions` 对普通账号恒 `403 Access denied.`（需裁判权限）；
   - 预检 `OPTIONS` 返回 `404` 且无 CORS 头，页面内无法发送 `Authorization`。
2. **API key 在站内无自助入口**：账号设置四个分页（Basic / Security / Two-Factor / Sessions）均无 key 区，16 个候选路径全 `404`（含页脚 Help 指向的 `/faq`）。合理推断该 API 面向赛事管理员，普通选手无从申请。
3. **唯一可行通道是 content script 抓 `/submissions?submitter=`**：
   - **固定 10 条/页**，`per_page` / `page_size` / `count` 三个参数全被忽略；
   - **页码越界会钳制到末页**（`page=3` / `4` / `99` 返回同一批），终止条件不能依赖空页；
   - 行内有机器可读属性（`.uoj-score` 的 `data-score` / `data-full`、`time[datetime]` 的 ISO 8601），比牛客好解析。
4. **`data-score` 可为 `null`**（`Compile Error` 与 `AC, TL` 两行两个属性都为 `null`）。`Number(null) === 0` 会把编译错误误判成零分，守卫必须写 `string | null`。
5. **满分不恒为 100**：`data-full` 实测出现 `10` / `25` / `110` / `999`。判断 AC 不能用 `score === 100`。
6. **Cloudflare 放行依据是 `cf_clearance` cookie，不是 UA 或 IP**：浏览器内用 `credentials:"omit"` 发同源 fetch 同样 `403`。因此 **background fetch 也不可靠**，必须 content script。
7. **`timeConsumed` / `memoryConsumed` 在编译错误行是字符串 `"/"`**，不能直接 `parseInt`。

### 与 `Submission` 模型的映射注意

- `submitId` 可从 `href="/submission/{id}"` 或 `textContent`（去 `#`）提取。
- `submitTime` 为 **ISO 8601 带 `+08:00`**，`Date.parse` 直接可用（三个平台中最省事）。
- `submitScore` 需要"分数 + 满分"两字段才能判断通过；`AC, TL` 这类混合结果**只能靠文本判定**。
- 题目信息（题名 + 题号）**在列表行内直接可得**，无需第二次请求。

### 剩余未闭合项

| 问题 | 状态 |
|---|---|
| 频率限制阈值 | 未测；本日约 60 次请求未触发 |
| 未登录但已通过 Cloudflare 校验的用户能否读 `/submissions` | 未验证（本机无法构造该会话） |

# 牛客（nowcoder） · 提交记录接口契约

> **verdict：❌ 页面内直连不可行 / ✅ 扩展内 DOM 抓取可行，且个人全量历史可达**
>
> 调研日期：2026-11-30（GMT+8）｜调研方式：`curl` 直连实测 + 真实浏览器（本机 Chromium）页面内探测 + 官方/第三方文档交叉验证
> 用途：判定"纯前端网页能否跨域直连"，产出可直接据此编写 TypeScript 守卫函数的字段级契约
>
> **标注约定**
> - 【实测 2026-11-30】= 当日真实请求观察到的行为，含状态码与响应片段。
> - 【文档/源码推断 + 链接】= 来自官方文档、第三方 API 文档或前端 bundle 的推断，未在当日复现。
> - 【未验证】= 无法证实，禁止据此编码。
>
> 索引：[总览](README.md) · [Codeforces](codeforces.md) · [AtCoder](atcoder.md) · [QOJ](qoj.md) · 牛客
>
> 本文不含实现代码。增量策略以"游标是什么、终止条件是什么"的文字描述给出。

---

> 本文基于登录态（账号 `青春猪头少年不会梦到带我打XCPC的学姐`，uid `62116790`）完成实测，**推翻了上一轮"每场最多 200 条 → 无法增量同步"的结论**：那条限制只作用于 `status-list` 的**全局未过滤流**，而个人提交有一条**覆盖全量历史**的 HTML 通道。
>
> 三层结论：
> 1. **JSON 层无解**：全站不回显 `ACAO`，且不存在用户维度的 JSON 端点（候选路径一律回落 SPA HTML）。
> 2. **HTML 层可行**：`/acm/contest/profile/{uid}/practice-coding` 返回**该用户全部提交**（实测 362 条 = 200 + 162，无重复，**含比赛提交**），`pageSize` 可放至 **200**，匿名可读。
> 3. **`status-list` 的正确用法被重新界定**：`basicUid` 是死参数，`searchUserName` 才是真的按用户过滤，且过滤后 `statusCount` 返回**该用户的真实总数**（不再是 200）。

## 1. 鉴权与 CORS

- **CORS：全站不返回 `access-control-allow-origin`**，这是本文最硬的否决项。`ac.nowcoder.com` 对 JSON 与 HTML 统一只给下面这组头，**即使显式携带 `Origin` 也不回显 ACAO**【实测 2026-11-30】：

```
HTTP/2 200
content-type: application/json;charset=UTF-8
access-control-allow-methods: PUT, DELETE, POST, GET, OPTIONS
access-control-max-age: 3600
access-control-allow-headers: x-requested-with,Authorization,langType
access-control-allow-credentials: true
…（无 access-control-allow-origin）
```

  `allow-credentials: true` + 缺失 ACAO 的组合意味着：**任何非 `ac.nowcoder.com` 源的 fetch 都会被浏览器拦截**，与是否登录无关。

- **鉴权分层（登录态复核后）**：

| 数据面 | 需要登录 | 形态 | 实测依据 |
|---|---|---|---|
| 个人全量提交记录 `practice-coding` | **否** | **HTML（服务端渲染）** | 登录态与 `credentials:"omit"` 匿名态均 `200`，均返回 `362 次提交`【实测 2026-11-30】 |
| 比赛提交列表 `status-list` | **否** | JSON | 带会话与不带会话均 `code:0`【实测 2026-11-30】 |
| 单题"查看他人的提交" `/acm/problem/{id}/submit-list` | **是** | HTML | `302 → /login`【实测 2026-11-30，匿名】 |
| 参赛历史 `contest-joined-history` | 本人 | JSON | 登录态 `200`；匿名实测该 uid 返回空 `dataList`【实测 2026-11-30】 |

  → 牛客**不需要用户额外提供任何凭证**；登录态只影响"单题他人提交"这类边缘数据。

## 2. 端点与响应契约

**A. 个人全量提交记录（HTML，主通道）**

```
GET https://ac.nowcoder.com/acm/contest/profile/{uid}/practice-coding
    ?&pageSize={1..200}&search=&statusTypeFilter=-1&languageFilter=-1
    &languageCategoryFilter=-1&languageKey=&orderType=DESC&page={n}
```

**覆盖面验证（本文最关键的一次实测）**【实测 2026-11-30】：

- 页面顶部声明 `362 次提交`；按 `pageSize=200` 取第 1、2 页 → `200 + 162 = 362` 行，`Set` 去重后仍为 **362**（无重叠）。
- 比赛内的提交 id 确实在列表中：`牛客练习赛130`（contest `93002`）的 7 条（如 `72227150`）全部命中。
- `submissionId` **严格降序**（`Number(id[i-1]) > Number(id[i])` 全页成立）。
- 覆盖时间跨度：拉动后实测最早记录 `2023-06`，最晚 `2024-12`，中间月份连续。

→ **该页面就是"个人全量提交档案"**，无需再逐场比赛拼接。

**行级 DOM 契约**【实测 2026-11-30，基于真实 HTML】：

```html
<tr>
  <td><a href="/acm/contest/view-submission?submissionId=74157179&amp;returnHomeType=1&amp;uid=62116790"
         target="_blank">74157179</a></td>
  <td><a href="/acm/problem/285347" target="_blank">三角谜题</a></td>
  <td><a href="/acm/contest/view-submission?submissionId=74157179&amp;returnHomeType=1&amp;uid=62116790"
         target="_blank" class="        font-green
    ">答案正确</a></td>
  <td><span class="match-score1">100</span></td>
  <td>487</td><td>6552</td><td>1838</td><td>C++</td>
  <td>2024-12-13 02:34:59</td>
</tr>
```

表头固定 9 列：`运行ID / 题目 / 运行结果 / 得分 / 运行时间(ms) / 使用内存(KB) / 代码长度 / 使用语言 / 提交时间`。

| 列 | 选择器 | 字段 | 类型 | 可空 | 进入 `Submission` 模型 |
|---|---|---|---|---|---|
| `td[1]` | `a[href*="submissionId="]` | `submitId` | `number`（`textContent` 即纯数字，**无 `#` 前缀**） | 否 | ✅ `submitId` |
| `td[1]` | `href` 查询参数 `submissionId` | `submitId`（冗余校验） | `number` | 否 | 建议作为主取值源（文本易受排版影响） |
| `td[2]` | `a[href^="/acm/problem/"]` | `problemId` | `number`（从 `href` 尾段提取，如 `285347`） | 否 | ✅ `problem.id` |
| `td[2].textContent` | — | `problem.name` | `string`（`"三角谜题"`，**无题号前缀**） | 否 | ✅ `problem.name` |
| `td[3].textContent` | — | `submitStatus` | `string`（**中文**） | 否 | ✅ `submitStatus`（映射见 4.3） |
| `td[3]` | `class` 含 `font-green` | 是否通过 | `boolean`（UI 提示，**不可作唯一依据**） | 否 | 辅助校验 |
| `td[4].textContent` | — | `submitScore` | `number`（**可为小数**：`100` / `0` / `52.38` / `66.67`） | 否 | ✅ `submitScore` |
| `td[5].textContent` | — | `timeConsumed` | `number`（ms；CE/RE 可能为 `0`） | 否 | 可选 |
| `td[6].textContent` | — | `memoryConsumed` | `number`（KB） | 否 | 可选 |
| `td[7].textContent` | — | `codeLength` | `number`（字节） | 否 | 可选 |
| `td[8].textContent` | — | `language` | `string`（`"C++"` / `"G++"` / `"PyPy3"`） | 否 | 可选 |
| `td[9].textContent` | — | `submitTime` | `string`（`"2024-12-13 02:34:59"`，**无时区标记**） | 否 | ✅ `submitTime`（需按 `UTC+8` 解析后转 epoch） |

**字段级注意点**：

1. **无 `data-*` 结构**：与 QOJ 不同，牛客这页完全没有机器可读属性，全部依赖 `textContent` 与 `href`。任何 UI 改版都会直接打断解析。
2. **缺失满分**：行内只有 `得分`，**没有 `fullScore`**。若产品需要"得分率"，必须另调 `problem-list`（见 C）或在领域模型里把 `maxScore` 标为 `undefined`。
3. **`submitTime` 无时区**：文本形如 `2024-12-13 02:34:59`，按站内 `UTC+8` 解释。`new Date("2024-12-13 02:34:59")` 在 Safari 会得到 `Invalid Date`，必须手动拆分或用 `"2024-12-13T02:34:59+08:00"` 形式。

**B. 比赛提交列表（JSON，仅作校验/补充）**

```
GET https://ac.nowcoder.com/acm-heavy/acm/contest/status-list
    ?token=&id={contestId}&page={n}&pageSize={n}&searchUserName={user}&_={ms}
```

- `token=` 空串即可；`_` 为防缓存时间戳。
- 信封：`{msg, code, data:{data[], isContestFinished, basicInfo, remoteLanguageOptions}}`，`basicInfo = {basicUid, contestId, pageCount, pageSize, statusCount, searchUserName, pageCurrent}`。

`data.data[]` 字段契约【实测 2026-11-30】：

| 字段 | 类型 | 可空 | 进入领域模型 | 说明 |
|---|---|---|---|---|
| `submissionId` | `number` | 否 | ✅ `submitId` | 与 HTML 通道同源同值 |
| `userId` | `number` | 否 | ❌ | 数字 uid |
| `userName` | `string` | 否 | ❌ | 展示名，可含中文 |
| `problemId` | `number` | 否 | ✅ `problem.id` | |
| `index` | `string` | 否 | 间接 | 题号（`"D"`） |
| `statusMessage` | `string`（中文） | 否 | ✅ `submitStatus` | 无数字枚举 |
| `score` | `number` | 否 | ✅ `submitScore` | 可为小数（`173.33`） |
| `fullScore` | `number` | 否 | ✅ `problem.maxScore` | **HTML 通道缺失，此处有** |
| `time` / `memory` / `length` | `number` | 否 | 可选 | ms / KB / 字节 |
| `language` / `languageName` / `languageCategoryName` / `displayLanguage` | `string` | 否 | 可选 | 四级粒度 |
| `isTeam` | `boolean` | 否 | 间接 | 组队提交 |
| `submitTime` | `number`（**毫秒**） | 否 | ✅ `submitTime` | 注意与 CF/AtCoder 的秒级相差 1000 倍 |
| `colorLevel` / `scoreColorLevel` | `number` | 否 | ❌ | UI 配色 |

真实响应样例（数组截断至 2 条）【实测 2026-11-30】：

```json
{
  "msg": "OK", "code": 0,
  "data": {
    "remoteLanguageOptions": [],
    "isContestFinished": true,
    "basicInfo": {"basicUid": -1, "contestId": 144191, "pageCount": 40,
                  "pageSize": 5, "statusCount": 200, "searchUserName": "", "pageCurrent": 1},
    "data": [
      {"memory":544,"length":1994,"index":"D","languageCategoryName":"C++","scoreColorLevel":1,
       "language":"C++","userName":"CHENY1n","displayLanguage":"C++","userId":862706176,
       "colorLevel":2,"languageName":"C++（clang++18）","isTeam":false,"statusMessage":"答案错误",
       "score":173.33,"submissionId":85792945,"submitTime":1795981100000,"fullScore":200,
       "time":4,"problemId":329199},
      {"memory":556,"length":1491,"index":"D","…":"同上结构，submissionId=85792944，statusMessage=答案错误"}
    ]
  }
}
```

**C. 比赛题目元数据（JSON，用于补 `fullScore` 与难度）**

`GET https://ac.nowcoder.com/acm/contest/problem-list?token=&id={contestId}&page=1&pageSize=100` → `code:0`，元素含 `problemId`、`index`、`title`、`totalScore`、`submitCount`、`acceptedCount`、`submitPersonCount`、`myStatus`【实测 2026-11-30】。

**D. 参赛历史（JSON）**

`GET https://ac.nowcoder.com/acm-heavy/acm/contest/profile/contest-joined-history?token=&uid={uid}&page=1&onlyJoinedFilter=true&searchContestName=&onlyRatingFilter=false&contestEndFilter=true` → 登录态 `200`（该账号 43 场比赛）；**匿名同请求返回空 `dataList`**【实测 2026-11-30】。→ 该端点需本人登录态。

## 3. 结果文本枚举（statusMessage）

**无数字枚举，只有中文字符串**。本次两批样本合并（362 条个人全量 + 1200 条比赛采样）共观测到 **9 个取值**【实测 2026-11-30】：

| `statusMessage` | 个人样本(362) | 比赛样本(1200) | 建议映射 |
|---|---|---|---|
| `答案正确` | 169 | 577 | `AC` |
| `答案错误` | 163 | 487 | `WA` |
| `运行超时` | 10 | 39 | `TLE` |
| `段错误` | 12 | 32 | `RE` |
| `编译错误` | 2 | 35 | `CE` |
| `内存超限` | 2 | 15 | `MLE` |
| `执行出错` | 2 | 9 | `RE` |
| `浮点错误` | 0 | 5 | `RE` |
| `运行错误` | 2 | 1 | `RE` |

> 风险：`statusTypeFilter` 参数的存在暗示后端有数字状态码，但两个端点**都不返回它**。前端必须按字符串映射，并对未知串回落 `UKE`；后端若改文案（简繁/英文 i18n），映射即失效。

## 4. 分页与增量终止

- **排序**：主通道按 `submissionId` **降序**（新→旧），实测 362 行全序严格递减【实测 2026-11-30】。
- **分页参数**：`page`（1-based）、`pageSize`。
  - 主通道 `practice-coding`：`pageSize=200` → 200 行；`pageSize=300` / `500` / `1000` → **0 行**（不是报错，是返回空表）→ **有效上限 200**，守卫需把 `>200` 视为非法而不是"没数据"【实测 2026-11-30】。
  - 备用 `status-list`：`pageSize` 上限 **50**（`100` 返回 `{"msg":"pageSize is too big :100","code":1}`）。
- **越界钳制（必须处理）**：`practice-coding?page=99&pageSize=10` 返回末页 2 行而非空表；`status-list?page=5/8` 与 `page=4` 返回**同一批 50 条**【实测 2026-11-30】。→ **不能依赖"空页"作终止条件**。
- **200 条上限的真实作用域（上一轮结论修正）**【实测 2026-11-30】：

| 场景 | `statusCount` | 说明 |
|---|---|---|
| `status-list` 无过滤 | **恒 200**（6 场比赛全部如此） | 全局流被硬截断，`pageCount=4`；`page≥5` 钳制 |
| `status-list&searchUserName={精确昵称}` | **该用户真实总数**（`93002` → 7、`92841` → 9、`90072` → 8，`pageCount` 各自正确） | **过滤有效且突破 200 窗口** |
| `status-list&basicUid={uid}` | 仍 200，`basicUid` 返回 `-1` | **该参数被服务端忽略** |

  → 上一轮"过滤不能突破窗口"的判断**错误**，`searchUserName` 确实能在用户维度给出准确总数与分页。真正不生效的是 `basicUid`。

- **增量策略（明确答案）**：
  - 主通道：游标 = 本地 `max(submissionId)`。以 `pageSize=200`、`page=1` 起翻，**遇到任一 `submissionId <= 本地 max` 即停止**；第二轮安全下线是"本页首行 id 与上页末行 id 相同"（越界钳制的特征）或"`page * 200 >= 页面声明的总提交数`"。
  - 总提交数从页面文本 `(\d+)\s*次提交` 提取（实测 `362`），**这是唯一可用的 total 来源**（该页无 `data-total` 属性；此前的 `data-total` 结论基于另一 uid 的页面版本，本次未复现）【实测 2026-11-30】。
  - 备用通道：逐场比赛 `status-list&searchUserName=`，用于校验主通道漏读（如比赛内提交）。

- **一个已确认的数据缺口（产品必须知道）**：团队赛（如 `2024牛客暑期多校训练营`，contest `81605`）用个人昵称检索返回 **0 条**，且个人全量页的月份分布中**恰好缺失 2024-08**（多校举办月）。→ **团队赛提交记在队伍维度，个人档案不覆盖**。这不是抓取遗漏，是维度差异【实测 2026-11-30】。

## 5. 反爬与稳定性

- 存在 `acw_tc` / `NOWCODERUID` / `NOWCODERCLINETID` cookie 下发（阿里云 WAF 特征）【实测 2026-11-30】。
- **本日实测未见限流**：连续 10 次 `status-list` 全 `200`、`code:0`；翻页请求（累计约 30 次，含 200 行大页）无一次失败【实测 2026-11-30】。
- 反爬强度：**HTML 与 JSON 都很宽容（无 JS 挑战，`curl` + UA 即可拿全页）**。真正的障碍是 CORS 与"无用户级 JSON 端点"这两条结构性限制，而非反爬。
- 稳定性：无第三方依赖；但端点无文档、无版本契约，且主通道**纯 HTML 结构**，改版风险高（建议在解析层加"表头 9 列文本校验"，失配即告警而非静默丢数据）。

## 6. 服务条款

- **未找到任何公开 API 文档或开放平台**；`ac.nowcoder.com` 未见接口说明页【实测 2026-11-30，与上一轮一致】。
- 未见"禁止程序化访问"的明文条款，但也**没有授权**——"未禁止、未许可"灰区。**不得据本报告声称牛客允许程序化访问。**
- 由于 ACAO 缺失，浏览器端本就只能借助扩展；建议在扩展中显式提示"仅抓取本人数据"，降低合规风险。

## 7. 实测记录表

| 日期 | 请求 | 结果 | 登录态要求 |
|---|---|---|---|
| 2026-11-30 | `GET /acm/contest/profile/62116790/practice-coding?pageSize=200&page=1` | `200` HTML，**200 行**，顶部 `362 次提交` | 否（登录态同结果） |
| 2026-11-30 | 同上 `page=2` | `200`，**162 行**，与第 1 页无重叠（去重合计 362） | 否 |
| 2026-11-30 | 同上 `pageSize=300 / 500 / 1000` | `200`，**0 行** | 是 |
| 2026-11-30 | 同上 `page=99&pageSize=10` | `200`，末页 2 行（**钳制**） | 是 |
| 2026-11-30 | 同上 `credentials:"omit"`（匿名） | `200`，10 行，`362 次提交` | **否** |
| 2026-11-30 | 比赛 `93002` 的 7 条 id（`72227150` 等）在主通道列表中 | **全部命中** → 主通道覆盖比赛提交 | 是 |
| 2026-11-30 | `status-list?id=144191&pageSize=50&basicUid=62116790` | `200`，**仍返回全站用户**，`basicUid=-1`，`statusCount=200` | 否 |
| 2026-11-30 | `status-list?id=144191&searchUserName={本人昵称}` | `200`，**仅本人记录**，`statusCount=7`、`pageCount=1` | 否 |
| 2026-11-30 | `status-list?id=93002/92841/90072&searchUserName={本人昵称}` | `statusCount` = 7 / 9 / 8（**真实总数**） | 否 |
| 2026-11-30 | `status-list?id=144191&page=6/20&pageSize=50` | 与 `page=4` **同一批 50 条**（钳制） | 是 |
| 2026-11-30 | `status-list?id=81605&searchUserName={本人昵称}` | `200`，`statusCount=0`（团队赛维度不同） | 否 |
| 2026-11-30 | `GET /acm-heavy/acm/contest/profile/contest-joined-history?uid=62116790` | `200`，43 场比赛 | **是**（匿名为空） |
| 2026-11-30 | 四个伪 JSON 端点（`/profile/status-list`、`/profile/practice-coding-list`、`/problem/submit-list` 等） | 全 `200` + **`text/html`（SPA 回退）** → 均为不存在的路径 | 是 |
| 2026-11-30 | 带 `Origin` 的 GET / OPTIONS | 均**无 ACAO**（仅 methods/headers/credentials） | 否 |
| 2026-11-30 | 浏览器登录态核对 | 已登录（Rating 1861 / 43 次比赛 / 362 次提交） | — |

## 8. 可行路径（供决策，非实现）

1. **扩展内 DOM 抓取（推荐，已验证全量可达）**：content script 在 `ac.nowcoder.com` 源内翻 `practice-coding`，`pageSize=200`，按 `submissionId` 降序增量。
2. **扩展 background fetch**：`host_permissions` 绕过 CORS 可拿 HTML 字符串，**且牛客 HTML 无 JS 挑战、匿名可读**，因此比 QOJ 更稳——但仍需解析 DOM，本质与方案 1 相同。
3. **JSON 通道**：仅 `status-list`（需逐场比赛 + `searchUserName`），适合做**校验**而非主通道；`fullScore` 只能从这里拿。
4. **页面内直连**：❌，无 ACAO，无解。

---
---

## 落地要点（本平台专属）

1. **个人全量历史可达，且不需要登录**：`/acm/contest/profile/{uid}/practice-coding` 匿名可读，实测 362 条全量（200 + 162，去重无重叠），`id` 严格降序，**包含比赛提交**（练习赛 130 的 7 条 id 全部命中），覆盖 2023-06 → 2024-12。
   → 这条通道让"逐场比赛拼接"变得不必要，是本平台最重要的发现。
2. **`pageSize` 有效上限是 200**，且 `300` / `500` / `1000` 返回**0 行而非报错**。守卫必须把 `> 200` 当作"非法参数"处理，否则会把"参数越界"误读成"没有数据"。
3. **页码越界钳制**：`page=99` 返回末页 2 行。终止条件需用"本页首行 id 与上页末行相同"或"`page * 200 >= 页面声明的总提交数`"双判定。
4. **总提交数只能从页面文本提取**（正则 `(\d+)\s*次提交`，实测 `362`）。该页**没有 `data-total` 属性**。
5. **`status-list` 的两个参数一死一活**：
   - `basicUid` **被服务端忽略**（返回全站用户、`basicUid: -1`、`statusCount` 仍 200）；
   - `searchUserName` **有效**，且过滤后 `statusCount` 返回**该用户真实总数**（实测 7 / 9 / 8）。
   → 上一轮"过滤不能突破 200 窗口"的判断是错的。
6. **解析脆弱性高于本报告其他三个平台**：纯 HTML、无任何 `data-*` 机器可读属性、结果全靠中文串（9 种变体）。建议加"表头 9 列文本校验"，失配即告警而非静默丢数据。
7. **`submitTime` 无时区**（`"2024-12-13 02:34:59"`）。`new Date("2024-12-13 02:34:59")` 在 Safari 返回 `Invalid Date`，必须手工拼成 `"2024-12-13T02:34:59+08:00"`。
8. **团队赛提交不在个人档案内**：多校训练营（`81605`）用个人昵称检索返回 0 条，个人全量页的月份分布**恰好缺 2024-08**。这是维度差异（记在队伍维度），不是抓取遗漏——产品上必须明示。

### 与 `Submission` 模型的映射注意

- HTML 通道的 `submitId` 是**纯数字文本**（无 `#` 前缀），建议从 `href` 的 `submissionId` 查询参数取值，抗排版变动。
- `submitTime`：JSON 通道是**毫秒**，HTML 通道是**无时区本地串**——同一平台内两种形态，解析层要分别处理。
- HTML 通道**没有 `fullScore`**：需要满分只能走 `status-list`（有 `fullScore`）或 `problem-list`（有 `totalScore`）。`problem.maxScore` 不可设为必填。
- 题名在 HTML 通道内**无题号前缀**（`"三角谜题"`），与 QOJ（`"#9545. Magical Set"`）不同，不需要剥离。

### 剩余未闭合项

| 问题 | 状态 |
|---|---|
| 频率限制阈值 | 未测；本日约 30 次请求（含 200 行大页）未触发 |
| 团队赛提交是否有独立可取端点 | 未找到；`searchUserName` 在团队赛维度无效 |
| `status-list` 是否存在数字状态码 | 端点不返回；`statusTypeFilter` 参数暗示存在，但不可得 |

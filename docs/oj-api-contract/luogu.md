# 洛谷提交记录抓取 · 接口契约调研报告

> 调研日期：2026-10-28
> 修订日期：2026-12-01（`count` 语义修正，见 §4.4）
> 调研方式：源码级调研（开源爬虫项目、社区维护 API 文档、洛谷前端类型定义）+ **登录态浏览器实测**（通过 Kimi WebBridge 驱动用户本机 Edge，在洛谷已登录页面内执行 fetch 验证）
> 除 §4.4 与标注修订日期的段落外，所有标注 `[实测]` 的结论均在 2026-10-28 于真实登录会话中验证通过。

---

## 1. 实验目的

为「MV3 浏览器扩展抓取当前登录用户的洛谷提交记录」确定可落地的数据契约：

1. 当前洛谷前端获取提交记录列表的真实 XHR 接口（URL、方法、请求头、参数、响应结构、分页机制）；
2. `status` 完整取值表；
3. `language` 整数 ID → 语言名称映射表；
4. 访问门槛与风控特征；
5. 从 MV3 content script 直接 fetch 的可行性。

## 2. 信息源与优先级

| 来源 | 内容 | 角色 |
|---|---|---|
| 登录态浏览器实测（本实验） | 接口行为、响应字段、状态/语言过滤、分页、错误形态 | 最高优先级 |
| `GET https://www.luogu.com.cn/_lfe/config`（免登录，实测 200） | `recordStatus`、`codeLanguages` 权威枚举 | 枚举权威源 |
| [luogu-api-docs](https://0f-0b.github.io/luogu-api-docs/)（社区维护） | 接口分类、参数类型（`RecordListParams`、`RecordBase`、`List<T>`）、CSRF 规则 | 结构参考（部分滞后） |
| CWXU-Algo [`luogu.go`](https://github.com/srcenchen/CWXU-Algo)（Go 爬虫，已失效的正则方案） | Record 结构、分页校验逻辑、`status==12=AC` 约定、未登录 302 结论 | 交叉验证 |
| 洛谷官方帮助页 | 对外展示的状态名称集合 | 名称参考 |

## 3. 实验过程

### 3.1 无登录态基线探测（调研者环境）

- `curl` 请求 `record/list?_contentOnly=1`：被网宿 CDN 挑战（`ws-action: cc` 302 + `C3VK` cookie）无限循环拦截，**纯脚本无法通过**，符合预期，转为登录态实测。
- 直连文档站 SSL 失败，改从 luogu-api-docs 的 GitHub 仓库拉取原始 `records.md`、`misc.md`、`luogu-api.d.ts` 成功。
- `GET /_lfe/config` **免登录返回 200**，拿到 `recordStatus` 与 `codeLanguages` 全量枚举。
- `problem/P1000?_contentOnly=1` 免登录返回 JSON：证明 `_contentOnly` 机制在公开页面仍有效（旧 DataResponse 管线）。

### 3.2 登录态实测（用户本机 Edge，Kimi WebBridge 驱动）

操作序列（每一步均在 `https://www.luogu.com.cn` 页面上下文执行）：

1. **打开记录列表页** → 页面正常渲染记录表格，确认处于登录状态（头像、登出入口可见）。页面显示 1955 条 / 98 页（该数字取自 `count` 缓存计数器，2026-12-01 复核时列表实际为 1957 条，见 §4.4）。
2. **抓包寻找数据 XHR** → 网络面板中 `record/list` 只有文档请求本身，无 JSON XHR；DOM 中无 `_feInjection` 注入；页面通过 `fecdn.luogu.com.cn/columba` 微前端 iframe 内拉取数据。
3. **探测三种数据触发方式**（核心一步，结果推翻文档假设）：

   | 触发方式 | 结果 |
   |---|---|
   | `?_contentOnly=1` | 200 `text/html` 空壳 ❌ |
   | 头 `x-luogu-type: content-only` | 200 `text/html` 空壳 ❌ |
   | 头 **`x-lentille-request: content-only`** | 200 `application/json` ✅ |

4. **契约核心验证**（均带 `x-lentille-request: content-only`）：

   - 第 1 页：信封 + 记录字段逐键采集；`perPage=20`、`count=1955`、20 行；
   - CE 记录采样：`status:2, score:null, time:0, memory:0`；
   - 第 2 页：id 无重叠，分页单调；
   - `status=12` 过滤：800 条，全部 `status==12`；
   - `status=14` 过滤：1109 条，全部 `status==14`；
   - `language=25` 过滤：2 条，全部 `language==25`；
   - 状态扫描 `status=0,1,2,3,4,5,6,7,11,12,14,21`：参数全部被接受（无 4xx），各值计数见 §5.2；
   - 他人记录：`user=1`（公开知名账号）返回 5518 条完整记录；**任意登录态可看别人记录**；
   - 错误形态：不存在的 uid（`user=2` 恰好无此用户）返回 **HTTP 500** + JSON 错误信封，非 404。

5. **登录态下复核 `_contentOnly` 失败**（与无登录态行为一致），确认该方式已彻底失效，与登录态无关。

## 4. 接口契约卡（全部 `[实测]`）

| 项 | 内容 |
|---|---|
| 方法 | `GET` |
| URL 模板 | `https://www.luogu.com.cn/record/list?user={uid}&page={n}` |
| **必需请求头** | `x-lentille-request: content-only`（缺失则返回 HTML 空壳） |
| 其他头 | 无。GET 无需 CSRF、无需 Referer、无需自定义 User-Agent |
| 认证 | 需任意洛谷登录态；登录后可读取**任意 uid** 的记录 |
| 分页 | `page` 从 1 开始；`perPage` 服务端固定 **20**；`count` 为**定期刷新的缓存计数器**，不可当实时总数（见 §4.4）；翻页无重叠，真实终点以「空页 / 短页」判定 |
| 过滤参数 | `status`、`language` 实测严格过滤；`pid`、`contestId`、`orderBy`（语义未验证） |
| 错误形态 | 目标 uid 不存在 → HTTP 500 + `{instance, template:"error", status:500, data:{errorCode,errorType,errorMessage}, user, time}` |

### 4.1 响应 JSON 实测样例（已脱敏）

```json
{
  "instance": "main", "template": "record.list", "status": 200, "locale": "zh-CN",
  "data": { "records": { "perPage": 20, "count": 1955, "result": [ {
      "id": 246000000, "status": 14, "enableO2": true, "score": 70,
      "time": 433, "memory": 8436, "sourceCodeLength": 1796,
      "submitTime": 1762954778, "language": 27,
      "user": { "uid": 0, "name": "{用户名}", "avatar": "...", "color": "Green", "ccfLevel": 0, "xcpcLevel": 6, "verified": true },
      "contest": null,
      "problem": { "pid": "T684526", "type": "T", "name": "{题目标题}", "difficulty": 3, "fullScore": 100, "submitted": true, "accepted": false }
  } ] } },
  "user": { "uid": 0, "name": "{用户名}" }, "time": 1793198775.62
}
```

> 上例 `count: 1955` 是缓存快照值，同一时刻列表实际条数可能多于此值（见 §4.4）。

### 4.2 字段要点（实测确认）

- 信封顶层键：`instance / template / status / locale / data / user / time`（无 `theme` 键）；
- `result` 实测为数组；类型定义提示也可能是对象形式（`{ [index]: T }`），解析时兼容；
- `time` 单位**毫秒**；`memory` 单位 **KB**（与 UI 显示一致）；
- `score`：CE 时为 `null`；部分分 0–100（实测 70/95/20/30/60）；
- CE 记录为 `score:null, time:0, memory:0`（**是 0 不是 null**，与第三方类型标注不同，以实测为准）；
- `problem` 标题键名为 **`name`**（第三方结构体中的 `title` 已过时）；
- `contest` 非空时形如 `{id, startTime, endTime, name}`；
- 记录按提交时间**倒序**（实测 id/时间单调递减）→ 支持以「本地最大 id」做增量终止；
- 页面数据由 `fecdn.luogu.com.cn/columba` 微前端 iframe 内 XHR 拉取，不经 `window._feInjection` 注入。

### 4.3 最小可复现指令（登录态浏览器控制台单行）

```
fetch('/record/list?user={uid}&page=1',{headers:{'x-lentille-request':'content-only'}}).then(r=>r.json()).then(j=>console.log(j.status,j.data.records.count,j.data.records.perPage,j.data.records.result[0]))
```

### 4.4 `count` 的语义：定期刷新的缓存计数器（2026-12-01 修订）

**结论：`count` 不是实时总数，不能作为「数据完整」或「已抓完」的判据；`records.result` 才是权威数据源。**

观测证据（2026-12-01，同一登录会话内连续请求）：

| 观测项 | 值 |
|---|---|
| `data.records.count` | 1955（多次请求保持不变） |
| 列表实际可翻到的记录条数 | **1957** |
| 差值 | ≥ 2，且方向为**偏低** |
| 滞后持续时间 | 已超过数分钟，远超单次全量同步耗时 |

机制推断（`[推断]`，与观测一致）：`count` 由后台任务周期性重算后写入缓存，列表接口直接读该缓存；新提交只写记录表、不即时更新计数器。因此偏差方向是偏低，且**不保证在一次抓取过程中收敛**。

由此得到的四条硬约束：

1. **不得**用 `count` 计算末页期望行数（`count - (page-1) × perPage`）。计数器偏低时末页实际行数多于期望值，按此校验必然误报为「记录数不正确」。
2. **不得**用 `ceil(count / perPage)` 作为终止页码。计数器偏低会**提前停止**，尾部若干条记录被静默丢弃——这是四种误用中后果最严重的一种，且不报错。
3. **不得**断言「去重后条数 === `count`」。该等式在计数器滞后的任意时刻都不成立。
4. **不得**把「分页期间 `count` 变化」当错误。计数器会在同步途中被刷新，属正常行为；只有 `perPage` 变化才意味着分页语义改变。

正确的终止条件（按判定顺序）：

| 条件 | 含义 |
|---|---|
| `result.length === 0` | 越界页，列表已到底 |
| `result.length < perPage` | 短页，即末页 |
| 出现 `id ≤ 本地已知最大 id` | 增量抓取到达已知边界 |
| 整页 `id` 均已出现过（`page ≥ 2`） | 服务端把越界页钳制回末页，防死循环 |

补充两条推论：

- **满页的末页会多花一次请求**：真实条数恰为 `perPage` 的整数倍时，末页不短，只能靠「空页」或「整页重复」收尾。这是换取正确性的必要代价。
- **`count` 唯一正确的用途是进度展示**，且应取 `max(count, 已抓条数)`；否则计数器偏低时进度会出现 `1957 / 1955` 这类倒挂。

## 5. 枚举表

### 5.1 language 映射表（0–34）

来源：`/_lfe/config` 的 `codeLanguages`，2026-10-28 免登录实测，与 CWXU 2026-08-08 抓取一致。标 † 为 `disabled:true`（历史记录仍会碰到，映射必须保留）：

| ID | 语言 | | ID | 语言 |
|---|---|---|---|---|
| 0 | Invalid † | | 18 | Visual Basic Mono † |
| 1 | Pascal | | 19 | Haskell |
| 2 | C | | 20 | Kotlin/Native † |
| 3 | C++98 | | 21 | Kotlin/JVM |
| 4 | C++11 | | 22 | Scala |
| 5 | 提交答案 | | 23 | Perl |
| 6 | Python 2 † | | 24 | PyPy 2 † |
| 7 | Python 3 | | 25 | PyPy 3 |
| 8 | Java 8 | | 26 | 文言 † |
| 9 | Node.js LTS | | 27 | C++20 |
| 10 | Shell † | | 28 | C++14 (GCC 9) |
| 11 | C++14 | | 29 | F#.NET † |
| 12 | C++17 | | 30 | OCaml |
| 13 | Ruby | | 31 | Julia |
| 14 | Go | | 32 | Lua |
| 15 | Rust | | 33 | Java 21 |
| 16 | PHP | | 34 | C++23 |
| 17 | C# Mono | | | |

### 5.2 status 取值表

列表层实测出现的值：`0 Waiting`、`1 Judging`（瞬态，查询时计数 0）、`2 CE`、`11 UKE`、`12 AC`、`14 Unaccepted`。**实测证据**：样本账号 1955 条记录的状态被 2/11/12/14 四类完整划分（35+11+800+1109=1955，与总数恰好相等）。

> 2026-12-01 注：该等式中的四个分项同样取自缓存计数器，只能证明四类计数在计数器口径下自洽，不能证明列表层不存在第五类状态。列表层的权威结论是「抽样行中仅出现 2/11/12/14」；若要封闭枚举，须遍历列表并按 `status` 统计实际行数。

| 值 | 含义 | shortName | 列表层实测 | 过滤参数实测 |
|---|---|---|---|---|
| 0 | 等待评测 | Waiting | 瞬态 | ✔ 有效（计数 0） |
| 1 | 评测中 | Judging | 瞬态 | ✔ 有效（计数 0） |
| 2 | 编译错误 | CE | ✔ | ✔ |
| 3 | 输出超限 | OLE | 未观测* | ✔（计数 0） |
| 4 | 内存超限 | MLE | 未观测* | ✔（计数 0） |
| 5 | 运行超时 | TLE | 未观测* | ✔（计数 0） |
| 6 | 答案错误 | WA | 未观测* | ✔（计数 0） |
| 7 | 运行时错误 | RE | 未观测* | ✔（计数 0） |
| 11 | 未知错误 | UKE | ✔ | ✔ |
| **12** | **通过** | **AC** | ✔ | ✔ |
| 14 | 未通过 | NAC | ✔ | ✔ |
| 21/22/23 | Hack 成功/失败/跳过 | — | 未观测 | ✔（计数 0） |
| -1 | 未显示 | N/A | — | — |

\* 「未观测」仅表示样本账号无此类记录，不能证明列表层不会产生；3–7 更可能保留在**测试点 detail** 层（`GET /record/:id` 的 `detail.judgeResult`）。抓取判定建议：**AC = status 12；CE = 2；其余终态 = 14**（兼容 CWXU「12=AC 其余非 AC」的约定）。

> 注意：2019–2020 年博客/旧爬虫引用的旧枚举（如「3=AC、4=WA」）**已过时**，以本表为准。

## 6. 访问门槛与风控

| 项 | 结论 | 可信度 |
|---|---|---|
| `/_lfe/config` | 免登录可取（枚举权威源，可作运行时刷新） | [实测] |
| `record/list` | 需任意登录态；登录后他人记录同样可见 | [实测] |
| 未登录行为 | 302 → `/auth/login`；无登录态脚本请求被 CDN 挑战拦截 | [第三方源码]+[实测受阻] |
| CDN 反爬 | 网宿 `ws-action: cc` 挑战 + `C3VK` cookie，纯脚本不可过；真实浏览器免疫 | [实测] |
| robots.txt | 旧快照 `Disallow: /record`，官方不欢迎爬该路径 | [第三方说法] |
| 频率限制 | 无公开文档；参考爬虫以 300ms/页持续全量抓取无异常；本实验连续 10+ 请求无限制 | [实测]+[第三方说法] |

## 7. MV3 content script 可行性结论：可行，且是唯一正确路径

> **可信度声明（2026-11-18 修正）**：本节**全部为机制推断 [推断]，未经真实 MV3 扩展实测**。当时仅实测了「页面源 fetch」这一层（WebBridge 在 `www.luogu.com.cn` 页面上下文执行 fetch，Cookie 自动携带、`x-lentille-request` 被服务端接受、200 返回 JSON）；从未加载过真实扩展，无 manifest 对照实验。以下为 Chrome 平台机制文档级常识推断：

1. content script 注入 `www.luogu.com.cn` 页面后，相对路径 fetch 与页面同源，自动携带 Cookie [推断]；
2. 自定义头 `x-lentille-request` 属「非简单请求」，会触发 CORS 预检——content script 的请求以页面源发出，同源预检必过；若改从 extension service worker 发送，则需 `host_permissions` 且依赖服务端 CORS 响应头（未验证），**故必须走 content script 方案** [推断]；
3. manifest 仅需 `content_scripts.matches: ["https://www.luogu.com.cn/*"]`，无需 `host_permissions` [推断]；
4. 增量抓取友好：倒序 + 本地最大 id 终止；**`count` 不可用于终止或完整性校验**（见 §4.4）；错误处理注意 uid 不存在返回 **500 信封**而非 404 [实测]；
5. 主要风险：登录态失效需识别（500 / 重定向 / 信封 `user` 为游客）；抓取节奏建议 ≥ 300ms/页。

**待实测**：写一个最小 MV3 扩展（manifest_v3，仅 `content_scripts.matches`、无 `host_permissions`），在洛谷页面内向 service worker 回传 fetch 结果，验证注入、Cookie、自定义头预检三点推断。

## 8. 仍开放的小问题（不阻塞开发）

- `orderBy` 参数取值与排序语义（未验证）；
- Waiting/Judging（0/1）记录的确切字段形态——需恰好抓到瞬态记录，`time/memory/score` 预期为 null；
- `record/:id` 的 detail 结构与测试点级状态枚举（本次未展开，列表抓取用不到）；
- 高频阈值未知（触发限流的具体 QPS）；
- **`count` 的刷新周期与触发条件未知**（2026-12-01 观测到滞后 > 数分钟、偏低 ≥ 2 条）；是否与访问量或定时任务相关，未测；也未知刚提交后计数器最长需要多久收敛。

## 9. 实验数据备忘（脱敏）

- 样本账号 `count` = 1955（缓存计数器），perPage=20；按 1955 推算的 98 页只是计数器的除法结果，不是真实页数（2026-12-01 同一账号列表实际 1957 条）；
- 状态分布：CE 35 / UKE 11 / AC 800 / Unaccepted 1109（合计 1955，与当时的计数器值相等）；
- `language=25`（PyPy 3）过滤命中 2 条；
- 跨页验证：page1 与 page2 首条 id 不同且无交集。


## 10. 信封 `user` 字段（登录态判定）

> 补充日期：2026-11-15。

Lentille 信封顶层 `user` 字段类型为「用户对象 ｜ null」：

- **登录**：`user` 为对象，必含正整数 `uid`（及 `name`、`avatar` 等）；
- **游客**：`user` 为 `null`（或键缺失）。

判定建议：`json.user ?? null === null` → 游客；否则校验 `Number.isInteger(u.uid) && u.uid > 0`，不满足按未登录兜底。

两点注意：

1. `record/list` 游客请求拿不到 JSON 信封（返回 HTML 壳，见 §4），故该判定只在成功解析信封后才有意义，属登录态的**第二层**判定；第一层是响应形态（非 JSON 即会话失效）；
2. `template === "error"` 的 500 错误信封（如 uid 不存在）不含有效 `user`，属错误路径，勿与游客混淆。

「游客 ⇒ `user: null`」目前标注 [源码推断]；可在任意免登录 lentille 页面（如 `/problem/list`）用隐身窗口对照验证：

```
fetch('/problem/list',{headers:{'x-lentille-request':'content-only'}}).then(r=>r.json()).then(j=>console.log(j.user))
```

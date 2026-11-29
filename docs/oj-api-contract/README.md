# OJ 平台提交记录接口 · 契约调研总览

> 调研日期：2026-11-30（GMT+8）
> 调研对象：Codeforces / AtCoder / QOJ / 牛客（nowcoder）
> 调研方式：`curl` 直连实测 + 真实浏览器（驱动本机 Chromium）页面内探测 + 官方/第三方文档交叉验证
> 用途：判定"纯前端网页能否跨域直连"，并产出可直接据此编写 TypeScript 守卫函数的字段级契约
>
> 各平台正文已按平台拆分，见下方索引。本文只保留跨平台结论，不含任何平台正文。
> 标注约定（【实测 2026-11-30】/【文档推断 + 链接】/【未验证】）在四份正文中各自定义。

---

## 0. 结论速览

| 平台 | verdict | 页面内跨域直连 | 扩展内可用性 | 增量游标 | 主要风险 |
|---|---|---|---|---|---|
| Codeforces | ✅ 可直连 | 可行（`ACAO: *`，且为简单请求无预检） | 不必要 | 全局单调 `id` | 文档限速 1 次/2 秒；gym 需按 `contestId` 分流 |
| AtCoder | ✅ 可直连（经第三方 kenkoooo）<br>官方路径 ❌ | 可行（`ACAO: *`） | 不必要 | `epoch_second`（含边界） | 完全依赖 kenkoooo；数据滞后约 1–4 分钟；官方站点已对提交页要求登录 |
| QOJ | ❌ 页面内直连<br>✅ 扩展内 DOM 抓取 | 不可行（预检 `404`） | **可行**：`/submissions?submitter=` 表格 | `submitId` 降序，10 条/页固定 | **`/api` 是 ICPC Contest API，无任何用户提交端点**；越界页码钳制；需 Cloudflare clearance |
| 牛客 | ❌ 页面内直连<br>✅ 扩展内 DOM 抓取 | 不可行（全站不回显 `ACAO`） | **可行且全量**：`practice-coding` 页 | `submissionId` 降序，`pageSize` ≤ 200 | 纯 HTML 无机器可读属性；无 `fullScore`；团队赛提交不覆盖 |

**一句话结论**：**页面内纯 fetch 直连只有 Codeforces 与 AtCoder**（后者全靠 kenkoooo）。QOJ 与牛客的**数据本身都能拿到**，但必须走扩展（DOM 抓取或 background 绕 CORS）；且 QOJ 的 API 路线已确认**不存在**——不是"缺 key"，而是"没有用户提交端点"。

---

## 1. 可达性矩阵

| 维度 | Codeforces | AtCoder(kenkoooo) | QOJ | 牛客 |
|---|---|---|---|---|
| 页面内 fetch | ✅ | ✅ | ❌（预检 404） | ❌（无 ACAO） |
| 扩展内 DOM 抓取 | 不必要 | 不必要 | ✅ **唯一可行通道** | ✅ **推荐主通道** |
| 扩展 background fetch（绕过 CORS） | ✅ | ✅ | ⚠️ 拿不到 `cf_clearance`，实测 403 | ✅（HTML 无 JS 挑战） |
| 需用户凭证 | 否 | 否 | 否（会话即可，但 API key 无处可获取） | 否 |
| 是否存在用户提交 API | ✅ `user.status` | ✅ kenkoooo v3 | ❌ **不存在**（`404`） | ❌ **不存在**（只有比赛维度 JSON） |
| 单次可读上限 | ~无（实测 11248 一次拿全） | 500/页 | **10/页**（无覆盖参数） | **200/页**（主通道） |
| 数据延迟 | 实时 | 1–4 分钟 | 实时 | 实时 |
| 契约可验证性 | 高（官方文档） | 中（第三方文档） | **中低（结构稳定但纯 HTML）** | 低（纯 HTML、无机器可读属性） |
| 解析脆弱性 | 低（JSON + 官方文档） | 低（JSON） | **中**（DOM + 结果文本 17 变体） | **高**（DOM + 中文结果串 9 变体） |

### 建议的抓取优先级

1. **Codeforces**：契约最完整、零凭证、可页面直连，`id` 游标使增量干净。**先做。**
2. **AtCoder**：零凭证、可页面直连，但需接受 1–4 分钟延迟，并把 kenkoooo 失效当常态设计降级。**次之。**
3. **牛客**：个人全量历史可一次拉全（`pageSize=200`），走扩展 DOM 抓取即可，无需登录。主要成本是解析脆弱性（中文结果串 + 无机器可读属性），建议加表头校验；产品上要明示"团队赛提交不纳入"。
4. **QOJ**：API 路线彻底关闭，不要再投入 key 相关工作量。走扩展 DOM 抓取 `/submissions?submitter=`，代价是 10 条/页 + 必须依赖用户已通过 Cloudflare 的真实浏览器会话。

---

## 2. 四份文档索引

每份文档**自包含**：verdict 抬头 + 标注约定 + 七节正文（鉴权与 CORS / 端点与响应契约 / 结果枚举 / 分页与增量终止 / 反爬与稳定性 / 服务条款 / 实测记录表）+ 平台专属落地要点 + `Submission` 模型映射注意 + 剩余未闭合项。不需要交叉翻阅即可开工。

| # | 文档 | 平台 | verdict | 核心通道 | 本平台剩余的未闭合项 |
|---|---|---|---|---|---|
| 1 | [codeforces.md](codeforces.md) | Codeforces | ✅ 可直连 | `GET /api/user.status?handle=&from=&count=` | 限流实际上限未测（不建议压测） |
| 2 | [atcoder.md](atcoder.md) | AtCoder | ✅ 可直连（仅经 kenkoooo）<br>官方 ❌ | `GET kenkoooo/v3/user/submissions?user=&from_second=` | kenkoooo 限流阈值与长期存活未知 |
| 3 | [qoj.md](qoj.md) | QOJ | ❌ 页面内 / ✅ 扩展内 | `GET /submissions?submitter=&page=`（HTML） | 频率限流未测；未过 CF 校验用户能否读列表未验证 |
| 4 | [nowcoder.md](nowcoder.md) | 牛客 | ❌ 页面内 / ✅ 扩展内 | `GET /acm/contest/profile/{uid}/practice-coding`（HTML） | 限流未测；团队赛维度缺口；无数字状态码 |

### 阅读提示

- **只关心"能不能在网页里直接 fetch"** → 看第 0、1 两张表即可，答案只有 Codeforces 与 AtCoder。
- **要动手写类型守卫** → 直接进对应平台文档的「端点与响应契约」字段级表格（名称 / 类型 / 可空性 / 是否进入 `Submission` 模型）。
- **要设计增量同步** → 进对应文档的「分页与增量终止」节；四个平台的终止条件各不相同，且有两处反直觉（CF 的 `from` 越界返回空数组而非报错，QOJ 与牛客的越界页码会被钳制到末页）。
- **被推翻的历史结论**（避免按旧版实现）：QOJ 的 API 并非 Codeforces 兼容层，且不存在用户提交端点；牛客的"200 条硬上限导致无法增量"不成立，个人全量历史可达。

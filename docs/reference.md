# AI Coach · 参考文档

> 这是项目的**详细说明**：架构、设计取舍、Prompt 组装、注入预算、备份格式、CSP 与各平台接口契约。
> 只想用起来的话看仓库根目录的 [README](../README.md)；这份文档面向要读代码或改代码的人。
> 章节编号、`文件:行号` 级别的细节都在这里，改动代码后请同步这一份。

面向算法竞赛练习者的 AI 教练项目。项目计划把 OJ 提交记录抓取、数据整理和 AI 分析串联起来，帮助用户回顾解题表现、发现薄弱环节并制定后续练习计划。

目前洛谷 / QOJ / 牛客的提交记录由浏览器扩展在登录态下抓取并导出 JSON，Codeforces / AtCoder 可在站点内直接绑定后同步；站点提供统计视图、体检与咨询双模式教练、题单进度与本地数据备份，全部数据留在浏览器本地。

## 如何使用

开箱即用：[AI-Coach](https://lezy233.github.io/AI-coach/)

## 项目组成

### 浏览器扩展

基于 Manifest V3 的提交记录导出工具，覆盖洛谷 / QOJ / 牛客三个平台（`src/extension/site.ts` 的 `SITES` 注册表）。content script 在对应的记录页与用户页注入操作面板，使用当前登录态请求提交记录，支持文字进度、中止抓取和 JSON 下载。

- 入口：`src/extension/content.ts`
- 清单：`extension/manifest.json`（扩展与站点各有自己的静态目录，见「构建产物」）
- 构建配置：`vite.config.extension.ts`
- 构建产物：`dist-extension/`
- 分发包：`dist/extension/ai-coach-extension.zip`（`pnpm pack:extension` 生成，随站点发布）

### 抓取与解析管线

抓取层负责登录态请求、分页、增量终止、进度回调、中止和分页一致性检查；解析层负责校验原始响应，并将其转换为统一的 `Submission` 领域模型。

- `src/platforms/luogu/fetch.ts`：分页抓取入口 `fetchSubmissions`
- `src/platforms/luogu/parse.ts`：响应校验与解析
- `src/platforms/luogu/contract.ts`：洛谷接口契约及状态映射
- `src/domain/submission.ts`：共享 `Submission`、`Verdict` 领域类型
- `docs/oj-api-contract/luogu.md`：接口调研与限制说明

### AI Coach 静态站点

基于 React 和 Vite 的 Web 产物，承载提交数据展示、统计、AI 体检与咨询，部署在 GitHub Pages。所有数据存在浏览器 IndexedDB 里，没有自建服务端。

- HTML 入口：`index.html`
- 应用入口：`src/web/main.tsx`
- 页面组件：`src/web/App.tsx`
- 本地数据库：`src/web/storage/db.ts`
- 提交记录 Hook：`src/web/hooks/useSubmissions.tsx`
- 备份包格式与收窄：`src/web/backup-format.ts`
- 备份读写：`src/web/backup-store.ts`；整体清空 `src/web/local-data.ts`；备份面板 `src/web/BackupPanel.tsx`
- AI 配置面板：`src/web/SettingsPanel.tsx`（七家 OpenAI 兼容服务商，配置以 AES-GCM 密文存储）
- 用户画像面板：`src/web/ProfilePanel.tsx`（结构化字段：水平定位 / 训练目标 / 专攻方向 / 短期目标 / 长期目标 / 每周题量）；题单面板：`src/web/ProblemListsPanel.tsx`
- 比赛参与判定：`src/domain/contest.ts`（把 `submitContest` 归类为赛内 / VP / 打星 / 练习 / 未知，见「比赛参与统计」）
- 代码习惯统计：`src/domain/code-habit.ts`（聚合 `Submission.metrics` 的语言分布与 AC 题目源码字节数分位，见「代码习惯（元数据层）」）
- 新手引导与示例数据：`src/web/OnboardingPanel.tsx`、`src/web/onboarding-storage.ts`（关闭状态）、`src/web/demo-data.ts`（可精确移除的示例夹具）；隐私告知：`src/web/PrivacyNote.tsx`
- 题单粘贴解析 / 完成度纯函数：`src/domain/list-parse.ts`、`src/domain/list-progress.ts`
- Prompt 组装（体检）：`src/analysis/prompt.ts`（`PROMPT_VERSION` 进分析指纹，改 prompt 必须 +1；小节已拆成 `buildProfileSection` / `buildGoalSection` / `buildKnowledgeBaseSection` / `buildStatsSection` / `buildSubmissionsSection` / `buildAdviceLedgerSection`，供体检与咨询两种模式共用；组装结果一并返回候选集与预算核算，供白名单同源校验与超预算拦截）
- 注入预算：`src/analysis/budget.ts`（把 `contextBudget` 拆成固定成本 / 题单展开 / 提交记录三段，见「注入预算」）、`src/analysis/submission-window.ts`（提交记录按时间倒序取窗口，体检与咨询共用同一套排序）
- 已给建议台账：`src/domain/advice-ledger.ts`（汇总历次体检的建议标题与跟进状态，供 prompt 约束「同一条建议不重复提」）
- 体检结果解析：`src/analysis/parse.ts`（`parseAnalysisResult` 做结构校验 + 题目白名单 + 本地回填；`parseAnalysisResultStructure` 只做结构校验，供备份恢复使用）
- Prompt 组装（咨询）：`src/analysis/consult-prompt.ts`（`CONSULT_PROMPT_VERSION`；复用上面的分节函数，额外注入问题、本地题单进度、最近一次体检结论与多轮历史，并一并产出白名单与预算核算）
- 咨询结果解析：`src/analysis/consult-parse.ts`（结构校验 + 题目 / 知识库引用白名单 + 本地回填名称与难度）
- 咨询记录与界面：`src/web/consult-log.ts`（会话分组）、`src/web/ConsultPanel.tsx`
- 知识库检索：`src/analysis/kb-retrieve.ts`（`retrieveKb`：没有问题时按难度带展开题单，有问题时按关键词命中展开；展开规模由调用方划拨的 `expansionBudget` 决定；导出候选题目键供白名单校验）
- 提交脱敏：`src/analysis/anonymize.ts`（prompt 内的 `submitId` 换成稳定伪 ID）
- 模型请求：`src/analysis/client.ts`（`requestChatCompletion`，体检与咨询共用）
- 分析指纹：`src/web/analysis-fingerprint.ts`（`promptVersion` + `kbVersion` + 提交快照 + 模型配置 + 画像 + 上一轮结果 + 已给建议台账）
- 体检触发判定：`src/web/analysis-due.ts`（双判据纯函数 + 「稍后提醒」的关闭状态存取）
- 教练知识库：`src/domain/kb.ts`（类型、守卫、内容版本哈希）、`src/domain/kb-markdown.ts`（技巧 / 题单文档解析）、`src/kb/index.ts`（静态装配与 `KB_VERSION`）
- 知识库数据：`docs/kb/tips/*.md`（技巧，一篇一条）与 `docs/kb/packs/*.md`（题单包），均为 markdown 文档，格式见 `docs/kb/README.md`，构建时自动发现
- 知识库正文渲染：`src/web/markdown-blocks.ts`（极简 markdown 块解析，零依赖）、`src/web/MarkdownBlocks.tsx`（块 → 元素，知识库与咨询回复共用）
- 知识库面板：`src/web/KnowledgePanel.tsx`；Prompt 检查器：`src/web/PromptInspectorPanel.tsx`（可切换体检 / 咨询预览，渲染层折叠提交记录正文，见 `src/web/prompt-preview.ts`）
- 知识库扩容清单：`src/domain/kb-gaps.ts`（缺口聚簇、覆盖判定、markdown 导出）、`src/web/KbGapSection.tsx`（挂在知识库面板末尾）
- 厂商与模型清单：`src/web/ai-providers.ts`（服务商注册表为 `src/web/providers.json`）
- 构建配置：`vite.config.ts`（构建期注入 CSP meta，见「内容安全策略」）
- 构建产物：`dist/`

## 构建产物

静态站点和浏览器扩展使用独立的 Vite 配置、静态目录与输出目录，互不影响：`public/` 只服务站点（favicon 等），`extension/` 只服务扩展（manifest）。

| 产物 | 构建命令 | 配置 | 输出目录 |
| --- | --- | --- | --- |
| AI Coach 静态站点 | `pnpm build` | `vite.config.ts` | `dist/` |
| 洛谷浏览器扩展 | `pnpm build:extension` | `vite.config.extension.ts` | `dist-extension/` |
| 扩展分发包（zip） | `pnpm pack:extension` | `scripts/pack-extension.mjs` | `dist/extension/` |
| 站点 + 扩展分发包 | `pnpm build:release` | 依次执行上面三条 | `dist/`（含 `dist/extension/`） |

`dist/extension/` 里有四个文件，全部随站点发布：

- `ai-coach-extension.zip`：稳定文件名，作为 **本站镜像**；主下载链接指向它在 GitHub Releases 里的同名副本；
- `extension-package.json`：版本、体积、sha256、构建时间、Releases 标签与下载地址。页面据此显示「下载扩展 v0.2.0（zip，9 KB）」并决定主链接指向哪里；未打包安装的扩展不会自动更新，版本号是用户判断要不要重下的唯一依据，因此以 `extension/manifest.json` 为唯一数据源；
- `release-notes.md`：Releases 页正文，CI 直接把它交给 `gh release create --notes-file`，站点与 Releases 的安装步骤是同一份文字；
- `index.html`：直接分享目录链接时的落地页（安装四步 + 下载按钮）。



## 本地开发

仓库统一使用 pnpm，版本由 `package.json` 的 `packageManager` 字段声明。建议使用 Corepack 激活对应版本，不要生成或提交 `package-lock.json`。

安装依赖：

```bash
corepack enable
pnpm install
```

常用命令：

```bash
pnpm dev              # 启动静态站点开发服务器
pnpm build            # 构建静态站点
pnpm preview          # 预览静态站点构建产物
pnpm build:extension  # 构建 MV3 浏览器扩展
pnpm pack:extension   # 把扩展打成 dist/extension/ai-coach-extension.zip
pnpm build:release    # 站点 + 扩展 + zip，等于线上发布的那一份产物
pnpm test             # 运行测试
pnpm lint             # 运行 ESLint
```

本地验证下载链路（`dist/extension/` 没有扩展包时，页面会明确说「这份构建没有附带扩展包」而不是给一个死链）：

```bash
pnpm build:release && pnpm preview
# 打开 http://localhost:4173/#/settings/account
```

## 使用浏览器扩展

**普通用户**：直接打开站点，进入「设置 › 账号与画像 › 洛谷」，点「下载扩展」，按折叠说明里的四步安装（解压到固定目录 → 开启开发者模式 → 加载已解压的扩展程序 → 打开洛谷记录页）。不需要 Node、不需要 clone 仓库，也不需要 GitHub 账号。

**开发者**：`pnpm build:extension` 后把 `dist-extension/` 作为「已解压的扩展程序」加载，改代码只需重新构建并在扩展管理页点「重新加载」。

抓取流程：

1. 登录洛谷并打开或刷新 `/record/*` 或 `/user/*` 页面。
2. 在右下角 AI Coach 面板中输入 UID，点击“抓取提交”；抓取时可查看文字进度或点击“中止抓取”。
3. 抓取完成后点击“导出 JSON”，回到站点的「设置 › 数据」导入。

扩展只注入洛谷记录页和用户页，请求由 content script 在当前页面登录态下发出。当前版本没有 popup、background service worker 或远程数据上传功能。

### 分发方式与限制

| 方式 | 现状 | 说明 |
| --- | --- | --- |
| GitHub Releases 压缩包 | 已支持 | 每次发布自动生成 `ext-v<版本>` 标签的 Release，附 `ai-coach-extension.zip`；站点主下载按钮直接链它 |
| 本站镜像 zip | 已支持 | `dist/extension/ai-coach-extension.zip`，主链接失效（Release 未生成/被删/仓库改名）时的备用通道 |
| Chrome 应用商店 | 暂不上架 | 需开发者账号（一次性 $5）与审核；门槛留到后续再做，届时才是「一键安装 + 自动更新」 |
| Edge 加载项 | 暂不上架 | 免费注册、审核通常更快；同一份 zip 可直接上传，后续可与 Chrome 一起补 |

安装方式本身仍是「下载 + 加载已解压」：这是不上架商店的必然代价，站点与 Releases 两处都把四步写清楚了。上架后站点主按钮应改为商店链接，Releases 与镜像继续保留（商店审核下架时仍有安装途径）。

### Releases 标签规则

- 标签形如 `ext-v0.2.0`，**取 `extension/manifest.json` 的 `version`**，不是 `package.json`。
- 站点主链接是 `releases/download/ext-v<版本>/ai-coach-extension.zip`，不是 `releases/latest/download/...`。用固定版本号是为了让页面上的「v0.2.0」与点下去拿到的包严格对应；`latest` 会随下一次发布漂移。
- 同一个版本重复发布时复用该标签，用 `gh release upload --clobber` 覆盖资产并刷新正文；因此**改了扩展就必须改 `version`**，否则新包会挂在旧标签下。
- 工作流的定时任务（每天重建模型目录）不会触碰 Releases，避免资产与正文天天被改写。
- 标签由工作流创建，不要手动建同名 tag：`gh release create` 遇到已存在但无 Release 的 tag 会直接失败。


导出的 JSON 包含来源、UID、导出时间和提交记录：

```json
{
  "source": "luogu",
  "uid": 123456,
  "exportedAt": "2026-11-18T08:00:00.000Z",
  "submissions": [
    {
      "platform": "Luogu",
      "submitId": 246874350,
      "submitTime": "2025-11-12T12:16:19.000Z",
      "submitStatus": "AC",
      "submitScore": 100,
      "submitContest": null,
      "problem": {
        "platform": "Luogu",
        "id": "T684525",
        "name": "隔墙花影旧相知",
        "difficulty": 1
      }
    }
  ]
}
```

## GitHub Pages

静态站点使用相对资源路径（`base: './'`），可部署到用户站点或项目站点子路径。路由是 hash 形式（`#/settings/account`），不需要 404 回退配置。日常发布由 `.github/workflows/deploy.yml` 完成：push 到 `main`、每天定时重建目录数据、或手动触发，都会重新构建并部署 `dist/`。

工作流在构建前会跑 `pnpm lint` 与 `pnpm test`，构建走 `pnpm build:release`，然后由 `release` job 创建更新 Releases 上的扩展包，最后由 `deploy` job 发布 `dist/`。`deploy` 依赖 `release`：页面主下载链接指向 Releases，先发页面后发资产会给用户一段 404 窗口，因此 Release 失败就整次不发布。

`release` job 需要 `contents: write`（已在 job 级声明）。若组织策略把 GITHUB_TOKEN 上限压成只读，那一步会以 `Resource not accessible by integration` 失败——此时应放宽 Actions 的 Workflow permissions，而不是把页面和 Release 之间的顺序依赖去掉。

需要区分两件事：`dist-extension/`（扩展的可加载目录）**不应**直接发布；`dist/extension/ai-coach-extension.zip`（打包后的分发包）**是**要发布的，否则用户没有安装入口。


## 本地数据与测试样本

完整导出文件可能包含 UID、提交时间和练习记录，默认保存在本地的 `data/exports/`，该目录已被 Git 忽略。

自动化测试应使用 `src/test/fixtures/` 中最小化、脱敏后的样本，不直接依赖完整个人导出文件。

Web 站点中的 Dexie 数据库属于当前网站源；它与洛谷页面中的数据存储相互隔离，不会因为共用代码而自动同步。提交记录使用 `[platform+submitId]` 复合主键，不同平台的相同数值提交 ID 互不影响。

项目处于开发阶段，不提供旧数据迁移；数据库结构或 `Submission` 字段变更后，需要清除一次网站源下的旧 `AppDatabase` IndexedDB 数据。`v3`（新增 `profile` 与 `problemLists`）与 `v4`（新增 `consultLog`）都只是新增表、未改动既有键路径，因此旧数据会被完整保留，无须清库。`v5`、`v6` 与 `v7` 是例外：`v5` 把画像从三段自由文本改为结构化字段，`v6` 把体检结果的 `relatedProblems` 由裸题目改为带来源与理由的引用，`v7` 给画像新增训练目标 `goal`——旧记录缺字段会让渲染或 prompt 组装出错，因此升级时会分别**清空 `profile`（v5、v7）与 `analysisLog`（v6）两张表**（其余表原样保留）。删除「重做旧题」类目不涉及清库：历史记录经 `isCatalog` 会自动降级为 `other`。

`Submission` 新增 `metrics`（语言 / 耗时 / 内存 / 代码长度）**同样不需要清库**：读库时的 `normalizeSubmission` 会把整块缺失的 `metrics` 补成四个 `null`（与 `problem.tags` 的处理口径一致），只是旧记录的这几项统计为空，重新同步后才会补上。备份包同理——`parseSubmissionRecord` 把缺失的 `metrics` 归一为 `null`，因此 `schemaVersion: 4` 的旧包仍可导入。

## 用户级数据备份

「数据备份」面板把本机全部用户数据打成一个 JSON 包下载，或从备份包恢复。它与上面「导入提交记录」的分工是：后者只接收扩展采集的**单平台**信封（`source` 决定平台），这里的包跨平台混合，并额外带上分析历史、咨询记录、题单与画像。

落盘格式（`schemaVersion: 4`，日期均为带时区的 ISO 字符串）：

```json
{
  "schemaVersion": 4,
  "exportedAt": "2026-12-01T00:19:31.000Z",
  "profile": {
    "displayName": "",
    "level": "unspecified",
    "goal": "unspecified",
    "focus": "",
    "shortTermGoal": "",
    "longTermGoal": "",
    "weeklyProblems": null,
    "notes": "",
    "updatedAt": "2026-11-20T10:00:00.000Z"
  },
  "submissions": [{ "platform": "Luogu", "submitId": 246901955, "submitTime": "…", "submitStatus": "NAC", "submitScore": 70, "submitContest": null, "problem": { "platform": "Luogu", "id": "T684526", "name": "…", "difficulty": 3 } }],
  "analysisHistory": [{ "summary": "…", "suggestions": [{ "category": "提高难度", "title": "…", "detail": "…", "relatedProblems": [{ "platform": "Luogu", "id": "P3372", "name": "…", "difficulty": 5, "source": "pack-xxx", "reason": "…" }], "basis": "…" }], "followUp": [] }],
  "consultHistory": [{ "createdAt": "…", "sessionId": "…", "question": "…", "result": { "reply": "…", "problems": [], "kbRefs": [], "gaps": [] }, "rejected": [], "inputSummary": "…" }],
  "lists": [{ "id": "…", "name": "图论补强", "problems": [], "createdAt": "…", "updatedAt": "…" }]
}
```

- **覆盖范围以「清除会删什么」为准**。凡是 `clearLocalData` 会清空的表都必须进包，否则「清除全部本地数据」就成了不可逆的丢失入口——`v1` 漏掉咨询记录正是如此，`v2` 补上。`v3` 只改分析结果的形状：删掉自由文本 `masteryProfile`，`relatedProblems` 由裸题目改为带 `source` 与 `reason` 的引用（见「体检与咨询两种模式」）。`v4` 给画像新增训练目标 `goal`。两种形状语义不同，`v2` 与 `v3` 的包不再被接受。
- **API Key 绝不进包**。AI 配置存在 `localStorage` / `sessionStorage` 的密文里，备份层（`backup-store.ts`）从不读取它；序列化采用逐字段白名单（`backup-format.ts` 的 `toExport*`），任何未显式声明的字段都不会被写出。包里同样不含平台账号绑定——那是可随时重新校验的公开标识。
- **导入走已有的收窄管线**。提交记录复用 `platforms/bundle.ts` 的 `parseSubmissionRecord`（扩展信封与备份包共用同一实现），分析结果复用 `analysis/parse.ts` 的 `parseAnalysisResultStructure`，咨询结果复用 `analysis/consult-parse.ts` 的 `parseConsultResultStructure`（两者都只做结构校验、不做白名单——恢复时候选集已不可考），题单题目复用 `parseProblemRecord`。任一条不合规即整包拒绝，不会把原始 JSON 直接写入数据库。
- **导入是合并而非替换**。提交记录按 `[platform+submitId]`、题单按 `id` 覆盖，库中已有而包里没有的数据不会被删除；`profile` 为 `null` 时保留本地画像。
- **分析历史的去重与时间**。备份包只带 `AnalysisResult`，不含原始 `createdAt`，因此导入时按结果正文去重，并按包内顺序接在库中最后一条之后重新计时，使「最新一条仍是最后一条」这一界面假设成立；其 `inputHash` 带 `imported:` 前缀，不会命中「输入未变化就跳过调用」的判定。
- **咨询记录保留原始时间与会话 id**。会话分组、轮次顺序与「接着上一轮追问」都依赖它们，重新分配时间会把同一次咨询的追问拆散。去重按整条记录的规范化内容（含时间与会话 id）：重复导入同一个包不会堆出重复记录，而同一个问题在不同时间问两次仍各自保留。
- 整个恢复过程在一个 Dexie 事务内完成，任一步失败整体回滚。
- **清除全部本地数据**（同一面板的「危险操作」区）是两步操作：先统计并展示将被删除的提交、分析历史、咨询记录、账号、题单、画像条数，确认后才执行。它清空 Dexie 的六张表，并调用 `clearConfig()` 清除 AI 配置密文，随后刷新提交统计与账号面板状态。注意它与「AI 配置」面板里的「清除 AI 配置」是两件事：后者只删 storage 里的密文，不影响 IndexedDB 中的任何数据。

画像与题单的录入界面已落地：

- 「用户画像」面板写 `profile` 单例表（主键固定 `local`，保存即覆盖同一条记录），每一项都可留空；生成分析时画像现读现用，以「## 用户画像」小节注入 user content，未填写时整节省略并显式声明「本次未提供用户画像」。
- 画像是**结构化**的而不是三段自由文本：水平定位是受控枚举（`unspecified` / `beginner` / `competitive` / `xcpc`），训练目标是受控枚举（`unspecified` / `lanqiao` / `xcpc` / `other`），每周可投入题量是数字。二者会渲染成不同的句子——「入门」与「XCPC 专攻某块」需要的建议粒度不同，而「每周 40 题」直接是推荐量的上限。但**只有一份 prompt 模板**：字段渲染成画像小节里的不同句子，改画像不需要动 `PROMPT_VERSION`，历史体检也不会因为定位变化而失去连续性。
- 「题单」面板粘贴题号后**本地**解析（`src/domain/list-parse.ts`，零网络）：支持裸洛谷题号（`P1001`）与洛谷 / Codeforces 题目链接，同一题按 `platform + id` 去重，未识别的行原样列回。v1 不抓题目名，故题单内 `Problem.name` 一律为空串、`difficulty` 为 `null`，界面按题号显示（未命名题单显示为「P1001 等 7 题」）。
- 题单完成度（`src/domain/list-progress.ts`）由本机提交记录现算：同平台同 id 才计一次尝试，该题存在 `AC` 即视为通过；提交记录只遍历一次。

## 新手引导与示例数据

首屏的引导面板只在**本机确实没有任何数据**时出现（提交、分析、咨询、账号、题单、画像全空），一旦用户导入、绑定或载入示例数据就让位给真实界面。关闭状态记在 `localStorage`（键 `ai-coach:onboarding-dismissed`），可在「AI 配置」面板重新打开。

引导给三条路径：有备份包去「数据备份」导入；从零开始先填画像、再绑账号同步、最后生成分析或提问；或者载入示例数据先看效果。第三条是必要的——没有数据时用户无法理解体检与咨询的产出长什么样。

**示例数据**（`src/web/demo-data.ts`）三条约束：

- 题目全部取自内置知识库题单，题号与题目名真实存在——示例里一旦出现编造的题号，用户会以为模型本来就会编题号。测试会校验每道示例题都能在知识库里找到。
- 可精确移除：提交用固定的高位 `submitId`（9e9 以上，远离各平台真实编号区间），分析历史用 `demo:` 前缀的 `inputHash`，咨询记录用固定 `sessionId`。移除只删这些标记命中的记录。
- 不写画像——那是用户的自我描述，示例不该替用户填。

只要本机还留着示例数据，面板顶部就会一直显示横幅与「移除示例数据」按钮，避免用户在不知情的情况下把示例提交当成自己的训练记录。

各平台能力差异也写在引导里，因为新手最容易卡在「为什么洛谷没有同步按钮」：Codeforces 与 AtCoder 可在页面内直连同步，洛谷、QOJ 与牛客须由浏览器扩展抓取后导出 JSON 导入。

## 体检与咨询两种模式

两种模式共用同一套 prompt 分节函数、知识库检索层与请求通道，区别在注入什么、以及输出给谁消费。

| | 体检（AI 分析） | 咨询（AI 咨询） |
| --- | --- | --- |
| 触发 | 手动点击；输入未变化时按指纹复用旧结果，不重复计费；面板按双判据提示「该做体检了」，但**只提示不自动调用** | 随时提问，**不做指纹去重**（同一问题再问一次会重新生成） |
| 知识库展开依据 | 题单难度中位 vs 用户 AC 难度中位（差距 ≤1，最多 3 个） | 问题关键词命中（中文 2–4 字滑窗 + 英文整词），不受难度带限制 |
| 提交记录 | 按注入预算取最近 N 条（未设预算时全量） | 按注入预算取最近 N 条，且不超过 60 条（长期趋势由「统计数据」承担） |
| 额外上下文 | 上一轮分析结果（用于 followUp） | 本地题单进度、最近一次体检结论、同会话最近 3 轮问答 |
| 输出 | 刚性 schema（`summary` + `suggestions` + 可选 `followUp`），落 `analysisLog`，被下一轮 followUp 引用 | `reply` 自由文本 + `problems` / `kbRefs` / `gaps` 附件，落 `consultLog` 并按会话分组 |
| 版本号 | `PROMPT_VERSION`（进指纹） | `CONSULT_PROMPT_VERSION`（仅可观测性，不进指纹） |

**两种模式共用同一套事实性白名单**：模型引用的题号必须落在本次注入的候选集合内，题目名、难度与来源一律由本地候选集回填。差别只在候选集的构成——体检是「被展开的知识库题单 ∪ **本次注入的**提交记录里的题目」（后者供「巩固旧知识点」引用做错过的题），咨询是「被展开的知识库题单 ∪ 本地题单里尚未通过的题」。候选集与注入**同源**：预算裁剪后没注入的题目不在候选集里，模型引用它会被剔除——不能引用没见过的题号。解析层把两类问题分开处理：结构不合法直接失败（整篇不可信），编造题号则剔除该条并记入 `rejected`、其余内容照常返回，界面上会提示剔除了哪些。咨询额外校验知识库 id 必须真实存在。

体检的输出 schema 在 P3 做过一次精简：删掉了自由文本的 `masteryProfile`（按个人训练的量级，统计上不显著，既不可对账也没有消费方），`relatedProblems` 由「模型自报题目名与难度」改为「只给平台 / 题号 / 理由」。后者的收益不只是省 token——知识库题单的逐题清单本来就不注入题目名与难度，模型在这两项上只能编。

`gaps`（知识库未覆盖但回答需要的知识点）是知识库扩容的输入：它把「模型答不上来」变成可行动的清单。

**扩容清单**（`src/domain/kb-gaps.ts`）把历次咨询的 `gaps` 汇总成「接下来该补什么」，显示在知识库面板末尾：

- **聚簇**：主题先做规范化（全半角、大小写、空白、标点归一，保留 `+` `=` 这类符号——「C++」不能被归一成「C」），同义写法归成一条，主题展示最早出现的那次写法，其余写法单列。
- **覆盖判定是单向的**：知识库词条（技巧标题与标签、题单名与标签、题单里每道题的知识点）与缺口相等或更宽才算已覆盖；反过来不算——题单里有「线段树」的题，不代表知识库讲过「线段树懒标记」，判成已覆盖会让人漏补真正的缺口。包含判定要求缺口长度 ≥ 2，纯英文短词还必须落在词边界上，避免「图」命中一切、「dp」命中 `dprate`。
- **排序与样本**：待补充按被提到的次数降序，其次按最近出现时间；每条保留最多 3 条去重后的原始提问与模型理由——只给主题名的话，补文档的人无从判断该写技巧还是该补题单。
- **不落库**：清单完全由 `consultLog` 与当前知识库派生，因此知识库补完、重新构建后，对应条目自动从「待补充」移入「已覆盖」，不需要任何手工勾选。
- **导出**：可复制或下载 markdown（`kb-gaps-YYYY-MM-DD.md`），直接贴进 issue 或对着往 `docs/kb/` 写文档。

**「该做体检了」的判定**（`src/web/analysis-due.ts`）在打开页面时算一次，双判据任一满足即提示：距上次体检新增提交 ≥ 20 条，或距上次 ≥ 7 天**且确有新增提交**（没有新增时点「生成分析」只会命中指纹去重）。静态网页没有后台，自动调用会消耗 API 额度且无法中止，因此判定结果只渲染成一句话。「稍后提醒」的关闭状态记在 `localStorage`，在提交数继续增长或超过一周后失效——它是「这周别再提」，不是「以后都别提」。

## 注入预算

`contextBudget`（`resolveAnalysisParams` 按「上下文窗口 − 输出上限」的比例档位推导）是**整个 user content 的总预算**，不是某个小节的专用旋钮。组装层（`src/analysis/budget.ts`）按固定顺序花：

1. **固定成本**——system 提示、画像、训练目标、统计数据、已给建议台账、上一轮结果（体检）或历史轮次与题单进度（咨询）。不可裁剪，先量出来扣掉；
2. **题单展开**——按 `EXPANSION_BUDGET_RATIO = 0.35` 划一块给 `retrieveKb`，量出知识库小节的真实用量；
3. **提交记录**——剩下的全部给它，从最近一条往前逐条累加，填满为止。

顺序不能换：题单展开的实际占用要等检索完才知道，先划上限再量真实用量，余量全给提交记录——题单没展开时提交记录能拿满，展开得再多也不会把提交记录挤到零。

**裁剪口径是「最近 N 条」，N 由预算推导**（`pickWithinBudget`）。命中上限就**停止**而不是跳过继续找：跳着挑会让注入的时间分布失真，模型会误以为用户「最近只做了这几道、然后跳到很久以前」，比少给几条更糟。排序规则（`src/analysis/submission-window.ts`）带平台名与提交编号兜底——没有兜底键，同一时刻的两条记录在两次组装里的顺序可能不同，而裁剪恰好停在边界上时注入内容会跟着变，指纹却以为输入没变。

裁剪后小节标题写成「最近提交记录（注入条数 / 共 n 条）」，并在注入条数少于总数时显式声明「更早的提交没有注入：判断长期趋势请依据统计数据」。不声明的话，模型会把「没看到」读成「没做过」。

**超预算拦截**（`BudgetReport.overBudget`）：组装结果按 `chars / 4` 估算总量，超过 `budget × BUDGET_GUARD_RATIO(0.9)` 就不发请求，界面上给出估算值、预算、安全线、已裁剪到多少条，以及两条出路（调高预算档位 / 换更大窗口的模型）。这个比例同时也是**分配的目标线**——`resolveVariableBudget` 按它打折，因此「装配出来的内容」与「判定超预算的门槛」是同一条线，不会出现「按预算填满却被自己的安全线拦住」。只有固定成本本身就吃光预算时才会真的触发拦截。

**一处目录退化已修**：快照里有一批模型把 `outputLimit` 标成等于 `contextLimit`，`contextBudgetBounds` 直接用 `ctx − out` 会算出 **0 预算**，而 0 在下游一律被当成「没有预算约束」——这些模型反而既不裁剪提交记录也不收紧题单展开。现在对这种退化情况按「输出最多占一半窗口」预留，预算恒为正。

## 训练目标分流

不同目标需要的训练形态完全不同，而自由文本写不准、模型也推不稳，因此画像里有一个受控枚举 `goal`（`src/domain/profile.ts`），并由 `buildGoalSection` 渲染成「训练目标与平台策略」小节：

| 目标 | 平台广度 | 比赛建议 |
| --- | --- | --- |
| `lanqiao`（蓝桥杯 / 省赛 / 校赛） | 洛谷单平台专题题单即可，**不把「换平台」写成建议** | 不催 |
| `xcpc`（XCPC / ICPC） | 需覆盖 Codeforces、AtCoder 与牛客竞赛（必要时补 QOJ / CFGym） | **必须定期打比赛或 VP**，参赛频率不足时是高优先级建议 |
| `other` / `unspecified` | 按通用教练口吻，不假设需要拓宽平台 | 不主动催 |

小节里同时注入「用户当前有提交记录的平台」（取自本机提交记录），模型才能判断「拓宽平台」这条建议是空话还是真的缺一块。XCPC 目标还会额外提示代码可读性——队友要读你的代码来 debug。

## 比赛参与统计

「是不是比赛提交」在各家 OJ 上是完全不同的问题，只有两个平台能给出可靠答案（`src/domain/contest.ts`）：

| 平台 | 信号 | 判定 |
| --- | --- | --- |
| 洛谷 | `record.contest` 非空即 `{ id, startTime, endTime, name }` | 非空且提交时间 ≤ `endTime` 记为赛内；非空但晚于 `endTime` 记为赛后补题（启发式） |
| Codeforces / CFGym | `author.participantType` | `CONTESTANT` 赛内 / `VIRTUAL` VP / `OUT_OF_COMPETITION` 打星 / `PRACTICE` 练习 |
| AtCoder、QOJ、牛客 | 只有「题目属于哪场比赛」 | **一律 `unknown`** |

第三行是关键：AtCoder 的 `contest_id` 与 QOJ 题目链接里的 `/contest/{cid}/problem/{pid}` 都只是题目归属，不是参赛信号。把它们当成比赛提交会把几乎所有练习提交都算成打比赛，比不统计更糟。因此 `SubmissionStats.contest` 把这类平台单列进 `undeterminedPlatforms`，并在 prompt 规则里明确要求模型不得据此断言用户没打比赛。

统计维度含赛内提交数、VP 提交数、赛内 AC 数、练习提交数、去重后的参赛场次与 VP 场次、参赛覆盖题目数、最近一次参赛日期。

## 代码习惯（元数据层）

代码风格分析分两层，**只有第一层做了**。

**第一层：提交列表本来就有的执行特征**（`Submission.metrics` → `src/domain/code-habit.ts`）。零额外抓取、不外发任何源码：

| 平台 | 语言 | 耗时 | 内存 | 代码长度 |
| --- | --- | --- | --- | --- |
| 洛谷 | `language`（整数 ID，查 `LANGUAGE_NAMES` 表转名称） | `time`(ms) | `memory`(KB) | `sourceCodeLength`(字节) |
| Codeforces | `programmingLanguage` | `timeConsumedMillis` | `memoryConsumedBytes`（字节 → KB） | ✗ |
| AtCoder | `language` | `execution_time`(ms) | ✗ | `length`(字节) |
| 牛客 | `cells[7]` | `cells[4]`(ms) | `cells[5]`(KB) | `cells[6]`(字节) |
| QOJ | `cells[6]` | `cells[4]`(如 `"18ms"`) | `cells[5]`(如 `"4456kb"`) | `cells[7]`(如 `"7.6kb"` → 字节) |

四个字段全部可空，缺失一律是 `null` 而不是 `0`——「没测出耗时」与「耗时 0ms」是两件事。CE 行的耗时/内存在洛谷是 `0`、在 QOJ 是 `"/"`，两者语义不同，解析层分别处理。

`SubmissionStats.codeHabit` 只聚合两样：**语言分布**（按提交计数，同一道题换语言重交是真实信号）与 **AC 题目的源码字节数分位**（按题目去重，每题只取最后一次 AC——前面的提交往往是调试版本）。分位用最近秩、不做线性插值，返回的一定是真实出现过的长度。

**刻意不聚合耗时与内存**：这两个量跨题不可比（同一份代码在 O(n) 与 O(n²) 题上差三个数量级），中位数放进 prompt 只会诱导模型编出「你常数偏大」这类无法据以行动的结论。字段仍然落库，供将来做同题对比时使用。

这一层答不了「压行」「用逗号代替分号」「命名随意」——那些必须读源码。prompt 规则里明确禁止模型拿 `codeHabit` 断言这类结论，并要求它不要因为多了这个维度就专门凑一条「注意代码风格」的建议。

**第二层：源码风格分析**尚未实现，见 TODO。

## 建议只提一次

体检是周期性重新生成的：只要提交记录里还留着同样的薄弱点，模型每轮都会得出同一个结论，同一条建议被反复端上来。教练的义务是**把建议提出来**，不是每轮重复同一件事。

`src/domain/advice-ledger.ts` 把最近 12 轮体检汇总成台账（按标题归一化去重，记录首次/最近给出日期、重复次数与最近一次 `followUp` 状态，上限 20 条），注入「已给过的建议」小节，并要求模型默认不再重复提出——只有出现新事实（同一薄弱点在新提交里再次暴露）时才可重申，且必须在 `basis` 里写明理由。

刻意**不做本地硬性去重**：只有模型看得到「这是不是新事实」，本地按标题过滤会把合理的重申一起砍掉。台账进分析指纹（载荷版本升到 5），因此多一轮历史就会让旧结果失效，不会出现「prompt 变了却复用旧结果」。

同一次改动里删掉了「重做旧题」类目：新做的题会自然覆盖旧知识点，重做旧题既消耗新鲜感也暴露不出新问题，这条建议在实践中只会变成「为了凑一条建议而给」。历史记录经 `isCatalog` 自动降级为 `other`，无需清库。

## 当前边界

- 扩展目前只抓提交列表，不含题目详情或源代码。代码风格分析所需的源码只能走扩展 + 登录态逐平台实现（洛谷 `GET /record/{id}` 带 `x-lentille-request: content-only` 可取 `sourceCode`；Codeforces 的 `user.status&includeSources` 仅对本人账号生效且需 apiKey/apiSig 签名；AtCoder 与牛客的提交详情页需登录），尚未实现，详见 TODO。已实现的只有元数据层（见「代码习惯（元数据层）」）。
- 注入预算是**粗估**：`chars / 4` 不是分词，中文与 JSON 的实际 token 数会偏高，靠 `BUDGET_GUARD_RATIO` 的 10% 余量吸收。裁剪到边界时可能比真实上限略松或略紧，但不会再出现「几千条提交直接顶爆小窗口模型」。
- 提交记录按预算裁剪后，模型只能引用**注入过**的题目：更早的题虽然本机有，但不在候选集里，引用会被剔除。这是刻意的——模型没见过的题号给不出理由。
- AI 分析已接入七家 OpenAI 兼容服务商，其中智谱的对话接口不可浏览器直连（见下）。
- 咨询模式目前是**非流式**的：结构化输出与流式体验存在张力，`reply` 已固定为 JSON 第一个键，将来可只对 `reply` 做增量解析。升级触发条件是单次咨询等待明显超过 15–20 秒。
- 体检的「该做体检了」只在打开页面时判定一次，不会随时间自动变化——静态网页没有后台，页面不刷新就不会重新提示。
- 浏览器扩展的思考档位适配表（`src/web/reasoning-wire.ts`）尚未用真实 API Key 验证字段名：未选择档位时**不发任何字段**，因此默认路径不受影响；接入新服务商也未补适配表，UI 直接隐藏该控件而不是给一个不生效的下拉。
- 扩展暂不上架应用商店（门槛留到后续），只能「下载 zip + 加载已解压」安装，且不会自动更新（见「分发方式与限制」「Releases 标签规则」）。
- 洛谷接口没有稳定的公开 SLA，接口字段或访问策略变化可能需要同步更新解析层。
- 页面与本机数据都在浏览器同源下：站点部署在 `username.github.io/项目名` 时，该账号下**所有** Pages 项目共享同一 `localStorage` / `IndexedDB`。要隔离需绑定自定义域名。

## AI 配置存储

- 配置（含 API Key）使用 Web Crypto 的 AES-GCM 加密后写入浏览器存储，键名 `ai-coach:ai-config`。
- **「不保存 Key」默认开启**：密文写入 `sessionStorage`，关闭浏览器（会话结束）即自动清除；关闭后改写 `localStorage`，刷新与重开浏览器都会保留。这个开关**只决定 Key 存不存盘，不会匿名化发给模型的数据**。
- 没有 `crypto.subtle`（非安全上下文，例如 http + 非 localhost）时**拒绝保存**并提示，而不是退化成明文；历史遗留的 `plain.` 明文载荷在读取时会被清除。
- 面板提供「清除 AI 配置」按钮，同时清理 sessionStorage、localStorage 以及早期版本遗留的明文 `apiKey` / `model` 键。**它只管 AI 配置**：提交记录、分析历史与账号绑定在 Dexie 中，不受影响；要一并删除请用「数据备份」面板的「清除全部本地数据」。
- **这层加密是「本地防肩窥」，不是机密保护**。密钥由源码里的两个公开常量派生（`src/web/ai-providers.ts` 的 `CIPHER_SECRET` / `CIPHER_SALT`，先 `SHA-256` 再 `importKey`），而本项目是纯静态站点，构建产物谁都下载得到——**任何能读到源码的人都能解密自己浏览器里的这段密文**。它挡住的只是「随手打开 DevTools 就看到一串 `sk-` 开头的明文」；要真正保护密钥，必须把调用移到服务端（或改成用户口令 + PBKDF2 派生密钥，这条接口已经预留：换掉 `deriveCipherKey` 的输入即可）。

## 发给模型的内容与脱敏

- 提交记录的 `submitId` 在各家 OJ 上公开可查，拿到编号就能反查是谁提交的。因此 prompt 里只出现**本地伪 ID**（`platform + submitId` 的哈希前 12 位，形如 `S1a2b3c4d5e6f`）：稳定、不可逆，但足以让模型在单次分析内指代同一条提交。题目、判定、分数与比赛信息原样保留。
- 分析指纹仍使用真实 `submitId`——指纹不外发，不需要脱敏。
- 画像（称呼 / 水平定位 / 专攻方向 / 短期与长期目标 / 每周题量 / 补充说明）会原样进入 prompt；不想外发的内容不要填进画像。界面里的「你的数据去了哪里」把本机存什么、发给谁、发了什么、怎么删四件事写明。

## 内容安全策略

`vite.config.ts` 在**构建期**注入 `<meta http-equiv="Content-Security-Policy">`：`script-src 'self'`、`object-src 'none'`，`connect-src` 收敛到 `providers.json` 里的服务商域名与页面实际抓取的 OJ 域名。目的是在依赖被投毒时挡住「把 API Key 发到陌生域名」。

自定义 Base URL（自建代理）不在白名单里，需要在构建时显式加入：

```bash
CSP_EXTRA_CONNECT=https://your-proxy.example.com pnpm build
```

策略只在构建产物中生效，开发服务器不注入（HMR 需要 websocket）。

## 浏览器直连 AI 厂商的限制

静态站点直接从前端调用厂商 API，受浏览器 CORS 约束。七家服务商对话端点的预检实测结果（2026-12-08，`OPTIONS` 预检，无需 API Key）：

| 厂商 | 对话 `/chat/completions` | 说明 |
| --- | --- | --- |
| DeepSeek | ✅ | 回显具体 origin，允许 `Authorization` |
| Moonshot Kimi | ✅ | 同上 |
| 阿里百炼 | ✅ | `Access-Control-Allow-Origin: *` |
| MiniMax | ✅ | 回显具体 origin |
| SiliconFlow | ✅ | `*` + 允许任意请求头 |
| OpenRouter | ✅ | `*` + 允许任意请求头 |
| 智谱 GLM | ❌ | 预检响应**不带任何 `Access-Control-*` 头**，直连必然 `Failed to fetch` |

预检通过是必要非充分条件，个别服务仍可能拒绝实际 POST；用真实 Key 复核一次即可。

因此配置面板的「测试连接」用 `GET /models` 验证 Key 与网络，不发送对话请求——智谱的 `/models` 可直连，所以「测试连接成功」**不代表**能生成分析。智谱在 `providers.json` 里标了 `"browserDirect": false`，选中它且未填代理地址时面板会给出警告。要真正使用智谱，需要把 Base URL 指向自建代理，并把代理域名加入 CSP 白名单。

智谱免费的 flash 系列（如 `glm-4-flash`）不会出现在 `/models` 返回里，但可以正常调用，因此模型清单在 `src/web/ai-providers.ts` 中静态维护。

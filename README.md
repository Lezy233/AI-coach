# AI Coach

面向算法竞赛练习者的 AI 教练项目。项目计划把 OJ 提交记录抓取、数据整理和 AI 分析串联起来，帮助用户回顾解题表现、发现薄弱环节并制定后续练习计划。

目前支持从洛谷抓取提交记录并导出 JSON；AI Coach 静态站点和模型分析能力仍在开发中。

## 如何使用

开箱即用：[AI-Coach](https://lezy233.github.io/AI-coach/)

## 项目组成

### 浏览器扩展

基于 Manifest V3 的洛谷提交导出工具。content script 在洛谷记录页和用户页中注入操作面板，使用当前登录态请求提交记录，支持文字进度、中止抓取和 JSON 下载。

- 入口：`src/extension/content.ts`
- 清单：`public/manifest.json`
- 构建配置：`vite.config.extension.ts`
- 构建产物：`dist-extension/`

### 抓取与解析管线

抓取层负责登录态请求、分页、增量终止、进度回调、中止和分页一致性检查；解析层负责校验原始响应，并将其转换为统一的 `Submission` 领域模型。

- `src/luogu/fetch.ts`：分页抓取入口 `fetchSubmissions`
- `src/luogu/parse.ts`：响应校验与解析
- `src/luogu/contract.ts`：洛谷接口契约及状态映射
- `src/domain/submission.ts`：共享 `Submission`、`Verdict` 领域类型
- `docs/luogu-api-research.md`：接口调研与限制说明

### AI Coach 静态站点

基于 React 和 Vite 的 Web 产物，计划承载提交数据展示和 AI 教练交互，并部署到 GitHub Pages。当前支持选择扩展导出的 JSON 文件，将提交记录写入 Dexie 本地数据库，并反馈新增导入和覆盖的记录数。

- HTML 入口：`index.html`
- 应用入口：`src/web/main.tsx`
- 页面组件：`src/web/App.tsx`
- 本地数据库：`src/web/storage/db.ts`
- 提交记录 Hook：`src/web/hooks/useSubmissions.tsx`
- 备份包格式与收窄：`src/web/backup-format.ts`
- 备份读写：`src/web/backup-store.ts`；整体清空 `src/web/local-data.ts`；备份面板 `src/web/BackupPanel.tsx`
- AI 配置面板：`src/web/SettingsPanel.tsx`（七家 OpenAI 兼容服务商，配置以 AES-GCM 密文存储）
- 用户画像面板：`src/web/ProfilePanel.tsx`（结构化字段：水平定位 / 专攻方向 / 短期目标 / 长期目标 / 每周题量）；题单面板：`src/web/ProblemListsPanel.tsx`
- 新手引导与示例数据：`src/web/OnboardingPanel.tsx`、`src/web/onboarding-storage.ts`（关闭状态）、`src/web/demo-data.ts`（可精确移除的示例夹具）；隐私告知：`src/web/PrivacyNote.tsx`
- 题单粘贴解析 / 完成度纯函数：`src/domain/list-parse.ts`、`src/domain/list-progress.ts`
- Prompt 组装（体检）：`src/analysis/prompt.ts`（`PROMPT_VERSION` 进分析指纹，改 prompt 必须 +1；小节已拆成 `buildProfileSection` / `buildKnowledgeBaseSection` / `buildStatsSection` / `buildSubmissionsSection`，供体检与咨询两种模式共用；组装结果一并返回候选集，供白名单同源校验）
- 体检结果解析：`src/analysis/parse.ts`（`parseAnalysisResult` 做结构校验 + 题目白名单 + 本地回填；`parseAnalysisResultStructure` 只做结构校验，供备份恢复使用）
- Prompt 组装（咨询）：`src/analysis/consult-prompt.ts`（`CONSULT_PROMPT_VERSION`；复用上面的分节函数，额外注入问题、本地题单进度、最近一次体检结论与多轮历史，并一并产出白名单）
- 咨询结果解析：`src/analysis/consult-parse.ts`（结构校验 + 题目 / 知识库引用白名单 + 本地回填名称与难度）
- 咨询记录与界面：`src/web/consult-log.ts`（会话分组）、`src/web/ConsultPanel.tsx`
- 知识库检索：`src/analysis/kb-retrieve.ts`（`retrieveKb`：没有问题时按难度带展开题单，有问题时按关键词命中展开；导出候选题目键供白名单校验）
- 提交脱敏：`src/analysis/anonymize.ts`（prompt 内的 `submitId` 换成稳定伪 ID）
- 模型请求：`src/analysis/client.ts`（`requestChatCompletion`，体检与咨询共用）
- 分析指纹：`src/web/analysis-fingerprint.ts`（`promptVersion` + `kbVersion` + 提交快照 + 模型配置 + 画像 + 上一轮结果）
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

静态站点和浏览器扩展使用独立的 Vite 配置及输出目录，互不影响。

| 产物 | 构建命令 | 配置 | 输出目录 |
| --- | --- | --- | --- |
| AI Coach 静态站点 | `pnpm build` | `vite.config.ts` | `dist/` |
| 洛谷浏览器扩展 | `pnpm build:extension` | `vite.config.extension.ts` | `dist-extension/` |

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
pnpm test             # 运行测试
pnpm lint             # 运行 ESLint
```

## 使用浏览器扩展

1. 执行 `pnpm build:extension`。
2. 打开 Chromium 内核浏览器的扩展管理页，开启“开发者模式”。
3. 选择“加载已解压的扩展程序”，加载 `dist-extension/`。
4. 登录洛谷并打开或刷新 `/record/*` 或 `/user/*` 页面。
5. 在右下角 AI Coach 面板中输入 UID，点击“抓取提交”；抓取时可查看文字进度或点击“中止抓取”。
6. 抓取完成后点击“导出 JSON”。

扩展只注入洛谷记录页和用户页，请求由 content script 在当前页面登录态下发出。当前版本没有 popup、background service worker 或远程数据上传功能。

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

静态站点使用相对资源路径（`base: './'`），可部署到用户站点或项目站点子路径。执行 `pnpm build` 后，将 `dist/` 发布到 GitHub Pages 即可；可以通过 GitHub Actions 或 Pages 的 branch 发布方式完成部署。

浏览器扩展不属于静态站点产物，不应将 `dist-extension/` 作为 GitHub Pages 网站发布。

## 本地数据与测试样本

完整导出文件可能包含 UID、提交时间和练习记录，默认保存在本地的 `data/exports/`，该目录已被 Git 忽略。

自动化测试应使用 `src/test/fixtures/` 中最小化、脱敏后的样本，不直接依赖完整个人导出文件。

Web 站点中的 Dexie 数据库属于当前网站源；它与洛谷页面中的数据存储相互隔离，不会因为共用代码而自动同步。提交记录使用 `[platform+submitId]` 复合主键，不同平台的相同数值提交 ID 互不影响。

项目处于开发阶段，不提供旧数据迁移；数据库结构或 `Submission` 字段变更后，需要清除一次网站源下的旧 `AppDatabase` IndexedDB 数据。`v3`（新增 `profile` 与 `problemLists`）与 `v4`（新增 `consultLog`）都只是新增表、未改动既有键路径，因此旧数据会被完整保留，无须清库。`v5` 与 `v6` 是例外：前者把画像从三段自由文本改为结构化字段，后者把体检结果的 `relatedProblems` 由裸题目改为带来源与理由的引用——旧记录缺字段会让渲染或 prompt 组装出错，因此升级时会分别**清空 `profile` 与 `analysisLog` 两张表**（其余表原样保留）。

## 用户级数据备份

「数据备份」面板把本机全部用户数据打成一个 JSON 包下载，或从备份包恢复。它与上面「导入提交记录」的分工是：后者只接收扩展采集的**单平台**信封（`source` 决定平台），这里的包跨平台混合，并额外带上分析历史、咨询记录、题单与画像。

落盘格式（`schemaVersion: 3`，日期均为带时区的 ISO 字符串）：

```json
{
  "schemaVersion": 3,
  "exportedAt": "2026-12-01T00:19:31.000Z",
  "profile": {
    "displayName": "",
    "level": "unspecified",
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

- **覆盖范围以「清除会删什么」为准**。凡是 `clearLocalData` 会清空的表都必须进包，否则「清除全部本地数据」就成了不可逆的丢失入口——`v1` 漏掉咨询记录正是如此，`v2` 补上。`v3` 只改分析结果的形状：删掉自由文本 `masteryProfile`，`relatedProblems` 由裸题目改为带 `source` 与 `reason` 的引用（见「体检与咨询两种模式」）。两种形状语义不同，`v2` 的包不再被接受。
- **API Key 绝不进包**。AI 配置存在 `localStorage` / `sessionStorage` 的密文里，备份层（`backup-store.ts`）从不读取它；序列化采用逐字段白名单（`backup-format.ts` 的 `toExport*`），任何未显式声明的字段都不会被写出。包里同样不含平台账号绑定——那是可随时重新校验的公开标识。
- **导入走已有的收窄管线**。提交记录复用 `platforms/bundle.ts` 的 `parseSubmissionRecord`（扩展信封与备份包共用同一实现），分析结果复用 `analysis/parse.ts` 的 `parseAnalysisResultStructure`，咨询结果复用 `analysis/consult-parse.ts` 的 `parseConsultResultStructure`（两者都只做结构校验、不做白名单——恢复时候选集已不可考），题单题目复用 `parseProblemRecord`。任一条不合规即整包拒绝，不会把原始 JSON 直接写入数据库。
- **导入是合并而非替换**。提交记录按 `[platform+submitId]`、题单按 `id` 覆盖，库中已有而包里没有的数据不会被删除；`profile` 为 `null` 时保留本地画像。
- **分析历史的去重与时间**。备份包只带 `AnalysisResult`，不含原始 `createdAt`，因此导入时按结果正文去重，并按包内顺序接在库中最后一条之后重新计时，使「最新一条仍是最后一条」这一界面假设成立；其 `inputHash` 带 `imported:` 前缀，不会命中「输入未变化就跳过调用」的判定。
- **咨询记录保留原始时间与会话 id**。会话分组、轮次顺序与「接着上一轮追问」都依赖它们，重新分配时间会把同一次咨询的追问拆散。去重按整条记录的规范化内容（含时间与会话 id）：重复导入同一个包不会堆出重复记录，而同一个问题在不同时间问两次仍各自保留。
- 整个恢复过程在一个 Dexie 事务内完成，任一步失败整体回滚。
- **清除全部本地数据**（同一面板的「危险操作」区）是两步操作：先统计并展示将被删除的提交、分析历史、咨询记录、账号、题单、画像条数，确认后才执行。它清空 Dexie 的六张表，并调用 `clearConfig()` 清除 AI 配置密文，随后刷新提交统计与账号面板状态。注意它与「AI 配置」面板里的「清除 AI 配置」是两件事：后者只删 storage 里的密文，不影响 IndexedDB 中的任何数据。

画像与题单的录入界面已落地：

- 「用户画像」面板写 `profile` 单例表（主键固定 `local`，保存即覆盖同一条记录），每一项都可留空；生成分析时画像现读现用，以「## 用户画像」小节注入 user content，未填写时整节省略并显式声明「本次未提供用户画像」。
- 画像是**结构化**的而不是三段自由文本：水平定位是受控枚举（`unspecified` / `beginner` / `competitive` / `xcpc`），每周可投入题量是数字。二者会渲染成不同的句子——「入门」与「XCPC 专攻某块」需要的建议粒度不同，而「每周 40 题」直接是推荐量的上限。但**只有一份 prompt 模板**：字段渲染成画像小节里的不同句子，改画像不需要动 `PROMPT_VERSION`，历史体检也不会因为定位变化而失去连续性。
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
| 提交记录 | 全量 | 只注入最近 60 条（长期趋势由「统计数据」承担） |
| 额外上下文 | 上一轮分析结果（用于 followUp） | 本地题单进度、最近一次体检结论、同会话最近 3 轮问答 |
| 输出 | 刚性 schema（`summary` + `suggestions` + 可选 `followUp`），落 `analysisLog`，被下一轮 followUp 引用 | `reply` 自由文本 + `problems` / `kbRefs` / `gaps` 附件，落 `consultLog` 并按会话分组 |
| 版本号 | `PROMPT_VERSION`（进指纹） | `CONSULT_PROMPT_VERSION`（仅可观测性，不进指纹） |

**两种模式共用同一套事实性白名单**：模型引用的题号必须落在本次注入的候选集合内，题目名、难度与来源一律由本地候选集回填。差别只在候选集的构成——体检是「被展开的知识库题单 ∪ 提交记录里的题目」（后者供「重做旧题」），咨询是「被展开的知识库题单 ∪ 本地题单里尚未通过的题」。解析层把两类问题分开处理：结构不合法直接失败（整篇不可信），编造题号则剔除该条并记入 `rejected`、其余内容照常返回，界面上会提示剔除了哪些。咨询额外校验知识库 id 必须真实存在。

体检的输出 schema 在 P3 做过一次精简：删掉了自由文本的 `masteryProfile`（按个人训练的量级，统计上不显著，既不可对账也没有消费方），`relatedProblems` 由「模型自报题目名与难度」改为「只给平台 / 题号 / 理由」。后者的收益不只是省 token——知识库题单的逐题清单本来就不注入题目名与难度，模型在这两项上只能编。

`gaps`（知识库未覆盖但回答需要的知识点）是知识库扩容的输入：它把「模型答不上来」变成可行动的清单。

**扩容清单**（`src/domain/kb-gaps.ts`）把历次咨询的 `gaps` 汇总成「接下来该补什么」，显示在知识库面板末尾：

- **聚簇**：主题先做规范化（全半角、大小写、空白、标点归一，保留 `+` `=` 这类符号——「C++」不能被归一成「C」），同义写法归成一条，主题展示最早出现的那次写法，其余写法单列。
- **覆盖判定是单向的**：知识库词条（技巧标题与标签、题单名与标签、题单里每道题的知识点）与缺口相等或更宽才算已覆盖；反过来不算——题单里有「线段树」的题，不代表知识库讲过「线段树懒标记」，判成已覆盖会让人漏补真正的缺口。包含判定要求缺口长度 ≥ 2，纯英文短词还必须落在词边界上，避免「图」命中一切、「dp」命中 `dprate`。
- **排序与样本**：待补充按被提到的次数降序，其次按最近出现时间；每条保留最多 3 条去重后的原始提问与模型理由——只给主题名的话，补文档的人无从判断该写技巧还是该补题单。
- **不落库**：清单完全由 `consultLog` 与当前知识库派生，因此知识库补完、重新构建后，对应条目自动从「待补充」移入「已覆盖」，不需要任何手工勾选。
- **导出**：可复制或下载 markdown（`kb-gaps-YYYY-MM-DD.md`），直接贴进 issue 或对着往 `docs/kb/` 写文档。

**「该做体检了」的判定**（`src/web/analysis-due.ts`）在打开页面时算一次，双判据任一满足即提示：距上次体检新增提交 ≥ 20 条，或距上次 ≥ 7 天**且确有新增提交**（没有新增时点「生成分析」只会命中指纹去重）。静态网页没有后台，自动调用会消耗 API 额度且无法中止，因此判定结果只渲染成一句话。「稍后提醒」的关闭状态记在 `localStorage`，在提交数继续增长或超过一周后失效——它是「这周别再提」，不是「以后都别提」。

## 当前边界

- 目前仅实现洛谷提交列表抓取，不包含题目详情或源代码抓取。
- AI 分析已接入七家 OpenAI 兼容服务商，其中智谱的对话接口不可浏览器直连（见下）。
- 咨询模式目前是**非流式**的：结构化输出与流式体验存在张力，`reply` 已固定为 JSON 第一个键，将来可只对 `reply` 做增量解析。升级触发条件是单次咨询等待明显超过 15–20 秒。
- 体检的「该做体检了」只在打开页面时判定一次，不会随时间自动变化——静态网页没有后台，页面不刷新就不会重新提示。
- GitHub Pages 部署流程尚未实现。
- 洛谷接口没有稳定的公开 SLA，接口字段或访问策略变化可能需要同步更新解析层。
- 页面与本机数据都在浏览器同源下：站点部署在 `username.github.io/项目名` 时，该账号下**所有** Pages 项目共享同一 `localStorage` / `IndexedDB`。要隔离需绑定自定义域名。

## AI 配置存储

- 配置（含 API Key）使用 Web Crypto 的 AES-GCM 加密后写入浏览器存储，键名 `ai-coach:ai-config`。
- **「不保存 Key」默认开启**：密文写入 `sessionStorage`，关闭浏览器（会话结束）即自动清除；关闭后改写 `localStorage`，刷新与重开浏览器都会保留。这个开关**只决定 Key 存不存盘，不会匿名化发给模型的数据**。
- 没有 `crypto.subtle`（非安全上下文，例如 http + 非 localhost）时**拒绝保存**并提示，而不是退化成明文；历史遗留的 `plain.` 明文载荷在读取时会被清除。
- 面板提供「清除 AI 配置」按钮，同时清理 sessionStorage、localStorage 以及早期版本遗留的明文 `apiKey` / `model` 键。**它只管 AI 配置**：提交记录、分析历史与账号绑定在 Dexie 中，不受影响；要一并删除请用「数据备份」面板的「清除全部本地数据」。
- 加密口令内置在前端代码中，目的只是避免明文可读，**不是真正的机密保护**；需要更强保障时应把调用移到服务端。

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

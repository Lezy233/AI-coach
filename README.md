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
- AI 配置面板：`src/web/SettingsPanel.tsx`（DeepSeek / 智谱 GLM 两家，配置以 AES-GCM 密文存储）
- 用户画像面板：`src/web/ProfilePanel.tsx`；题单面板：`src/web/ProblemListsPanel.tsx`
- 题单粘贴解析 / 完成度纯函数：`src/domain/list-parse.ts`、`src/domain/list-progress.ts`
- Prompt 组装：`src/analysis/prompt.ts`（`PROMPT_VERSION` 进分析指纹，改 prompt 必须 +1）
- 教练知识库：`src/domain/kb.ts`（类型、守卫、内容版本哈希）、`src/domain/kb-markdown.ts`（技巧 / 题单文档解析）、`src/kb/index.ts`（静态装配与 `KB_VERSION`）
- 知识库数据：`docs/kb/tips/*.md`（技巧，一篇一条）与 `docs/kb/packs/*.md`（题单包），均为 markdown 文档，格式见 `docs/kb/README.md`，构建时自动发现
- 知识库正文渲染：`src/web/markdown-blocks.ts`（极简 markdown 块解析，零依赖）
- 知识库面板：`src/web/KnowledgePanel.tsx`；Prompt 检查器：`src/web/PromptInspectorPanel.tsx`（渲染层折叠提交记录正文，见 `src/web/prompt-preview.ts`）
- 分析指纹：`src/web/analysis-fingerprint.ts`（`promptVersion` + `kbVersion` + 提交快照 + 模型配置）
- 厂商与模型清单：`src/web/ai-providers.ts`
- 构建配置：`vite.config.ts`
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

项目处于开发阶段，不提供旧数据迁移；数据库结构或 `Submission` 字段变更后，需要清除一次网站源下的旧 `AppDatabase` IndexedDB 数据。`v3` 只是新增 `profile` 与 `problemLists` 两张表、未改动既有键路径，因此旧数据会被完整保留，无须清库。

## 用户级数据备份

「数据备份」面板把本机全部用户数据打成一个 JSON 包下载，或从备份包恢复。它与上面「导入提交记录」的分工是：后者只接收扩展采集的**单平台**信封（`source` 决定平台），这里的包跨平台混合，并额外带上分析历史、题单与画像。

落盘格式（`schemaVersion: 1`，日期均为带时区的 ISO 字符串）：

```json
{
  "schemaVersion": 1,
  "exportedAt": "2026-12-01T00:19:31.000Z",
  "profile": {
    "displayName": "",
    "goal": "",
    "notes": "",
    "updatedAt": "2026-11-20T10:00:00.000Z"
  },
  "submissions": [{ "platform": "Luogu", "submitId": 246901955, "submitTime": "…", "submitStatus": "NAC", "submitScore": 70, "submitContest": null, "problem": { "platform": "Luogu", "id": "T684526", "name": "…", "difficulty": 3 } }],
  "analysisHistory": [{ "summary": "…", "suggestions": [], "masteryProfile": "…", "followUp": [] }],
  "lists": [{ "id": "…", "name": "图论补强", "problems": [], "createdAt": "…", "updatedAt": "…" }]
}
```

- **API Key 绝不进包**。AI 配置存在 `localStorage` / `sessionStorage` 的密文里，备份层（`backup-store.ts`）从不读取它；序列化采用逐字段白名单（`backup-format.ts` 的 `toExport*`），任何未显式声明的字段都不会被写出。包里同样不含平台账号绑定——那是可随时重新校验的公开标识。
- **导入走已有的收窄管线**。提交记录复用 `platforms/bundle.ts` 的 `parseSubmissionRecord`（扩展信封与备份包共用同一实现），分析结果复用 `analysis/parse.ts` 的 `parseAnalysisResult`，题单题目复用 `parseProblemRecord`。任一条不合规即整包拒绝，不会把原始 JSON 直接写入数据库。
- **导入是合并而非替换**。提交记录按 `[platform+submitId]`、题单按 `id` 覆盖，库中已有而包里没有的数据不会被删除；`profile` 为 `null` 时保留本地画像。
- **分析历史的去重与时间**。备份包只带 `AnalysisResult`，不含原始 `createdAt`，因此导入时按结果正文去重，并按包内顺序接在库中最后一条之后重新计时，使「最新一条仍是最后一条」这一界面假设成立；其 `inputHash` 带 `imported:` 前缀，不会命中「输入未变化就跳过调用」的判定。
- 整个恢复过程在一个 Dexie 事务内完成，任一步失败整体回滚。
- **清除全部本地数据**（同一面板的「危险操作」区）是两步操作：先统计并展示将被删除的提交、分析历史、账号、题单、画像条数，确认后才执行。它清空 Dexie 的五张表，并调用 `clearConfig()` 清除 AI 配置密文，随后刷新提交统计与账号面板状态。注意它与「AI 配置」面板里的「清除 AI 配置」是两件事：后者只删 storage 里的密文，不影响 IndexedDB 中的任何数据。

画像与题单的录入界面已落地，备份包格式不变（仍是 `schemaVersion: 1`，字段白名单未改）：

- 「用户画像」面板写 `profile` 单例表（主键固定 `local`，保存即覆盖同一条记录），三项都可留空；生成分析时画像现读现用，以「## 用户画像」小节注入 user content，未填写时整节省略并显式声明「本次未提供用户画像」。
- 「题单」面板粘贴题号后**本地**解析（`src/domain/list-parse.ts`，零网络）：支持裸洛谷题号（`P1001`）与洛谷 / Codeforces 题目链接，同一题按 `platform + id` 去重，未识别的行原样列回。v1 不抓题目名，故题单内 `Problem.name` 一律为空串、`difficulty` 为 `null`，界面按题号显示（未命名题单显示为「P1001 等 7 题」）。
- 题单完成度（`src/domain/list-progress.ts`）由本机提交记录现算：同平台同 id 才计一次尝试，该题存在 `AC` 即视为通过；提交记录只遍历一次。

## 当前边界

- 目前仅实现洛谷提交列表抓取，不包含题目详情或源代码抓取。
- AI 分析只支持 DeepSeek 与智谱 GLM 两家 OpenAI 兼容接口。
- GitHub Pages 部署流程尚未实现。
- 洛谷接口没有稳定的公开 SLA，接口字段或访问策略变化可能需要同步更新解析层。

## AI 配置存储

- 配置（含 API Key）使用 Web Crypto 的 AES-GCM 加密后写入浏览器存储，键名 `ai-coach:ai-config`。
- **匿名模式默认开启**：密文写入 `sessionStorage`，关闭浏览器（会话结束）即自动清除；关闭匿名模式后改写 `localStorage`，刷新与重开浏览器都会保留。
- 面板提供「清除 AI 配置」按钮，同时清理 sessionStorage、localStorage 以及早期版本遗留的明文 `apiKey` / `model` 键。**它只管 AI 配置**：提交记录、分析历史与账号绑定在 Dexie 中，不受影响；要一并删除请用「数据备份」面板的「清除全部本地数据」。
- 加密口令内置在前端代码中，目的只是避免明文可读，**不是真正的机密保护**；需要更强保障时应把调用移到服务端。

## 浏览器直连 AI 厂商的限制

静态站点直接从前端调用厂商 API，受浏览器 CORS 约束。当前支持的两家实测结果：

| 厂商 | 模型列表 `/models` | 对话 `/chat/completions` | 说明 |
| --- | --- | --- | --- |
| DeepSeek | ✅ | ✅ | 可完整直连 |
| 智谱 GLM | ✅ | ❌ | 对话接口跨域预检不返回 `Access-Control-Allow-Origin`，直连必然 `Failed to fetch` |

因此配置面板的「测试连接」用 `GET /models` 验证 Key 与网络，不发送对话请求；智谱要真正生成分析，需要把 Base URL 指向自建代理（例如 AI Selector 仓库里的 `backend/server.py`）。

智谱免费的 flash 系列（如 `glm-4-flash`）不会出现在 `/models` 返回里，但可以正常调用，因此模型清单在 `src/web/ai-providers.ts` 中静态维护。

# 教练知识库文档

本目录存放随应用分发的教练知识库，**全部是 markdown 文档**。知识库是应用自带数据，不是用户数据：它不进备份包、不落 IndexedDB，改动后会在构建时被解析并注入分析 prompt。

## 目录结构

```
docs/kb/
├── tips/                  # 技巧条目，一个 .md 一条，构建时自动发现
│   ├── contest-reading.md
│   ├── cpp-sugar.md
│   ├── fast-io.md
│   ├── python-sugar.md
│   └── wa-checklist.md
├── packs/                 # 题单数据包，一个 .md 一个题单，构建时自动发现
│   └── intro-luogu.md
└── README.md              # 本文件（不会被解析）
```

`src/kb/index.ts` 通过 `import.meta.glob` 收取这两个目录下的所有 `.md`，分别用 `parseTipMarkdown` / `parsePackMarkdown` 解析，字段校验统一复用 `src/domain/kb.ts` 的守卫。**新增条目只需要放文件**，不必改代码；文件名与 `id` 无绑定关系，但建议一致以便检索。

## 技巧文档格式

```md
# C++ 关同步放宽输入：cin.tie(nullptr) 与 sync_with_stdio(false)

- id: tip-fast-io
- tag: C++, 常数优化, 输入输出

正文，可含段落、列表与代码块，直到文件结尾。
```

规则（任何一条不符都会在构建期报错，报错带文件名与行号）：

1. 一级标题 `# 标题` 必须存在且唯一，且位于文档最前；它就是技巧标题。
2. 元信息是 `- key: value` 列表，可用键只有 `id`、`tag`，两者都必填。
3. 元信息之后的全部内容都是正文，不允许为空；正文按原样进入 prompt，并在「教练知识库」面板中按 markdown 渲染（支持段落、`##`/`###` 标题、有序/无序列表、围栏代码块、行内 `code`）。

## 题单文档格式

```md
# 洛谷入门五题

- id: pack-luogu-intro
- description: 面向刚开始刷题的顺序结构与循环练习，每题都能独立完成。
- tag: 入门, 洛谷, 顺序结构

## 题目

| 平台 | 题号 | 题目 | 难度 | 知识点 |
| --- | --- | --- | --- | --- |
| Luogu | P1001 | A+B Problem | 1 | 顺序结构, 输入输出 |
```

规则：

1. 一级标题 `# 题单名` 必须存在且唯一，且位于文档最前。
2. 元信息可用键只有 `id`、`description`、`tag`；`id` 与 `tag` 必填，`description` 可省。
3. 必须有 `## 题目` 小节，且小节内只能有一张表头为 `平台 | 题号 | 题目 | 难度 | 知识点` 的表格。
4. `难度` 留空表示 `null`，否则必须是整数；`知识点` 用中英文逗号或顿号分隔。
5. 同一题单内不允许重复收录同一道题（平台 + 题号）。

## 与 prompt / 指纹的关系

- 技巧正文全文进入 prompt（逐行缩进注入）；题单只注入 `name`/`description`/`tags`/题数与题目的 `platform`/`id`/`topics`，**题目名与难度不进 prompt**。
- 任何文档内容变化都会改变 `KB_VERSION`（FNV-1a 64 位内容哈希），进而改变分析指纹，使旧分析结果失效并在下次分析时重新生成。
- 修改文档不会影响备份包格式（`schemaVersion` 与字段白名单不变）。

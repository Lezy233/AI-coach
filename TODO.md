# 项目代办清单

## Backlog
> 按优先级划分
- [x] 用户级数据导出（含导入恢复，见 `docs/reference.md`「用户级数据备份」）
- [x] 用户画像 + 跟课题单录入
- [x] 双模式教练（体检 + 咨询）
	- [x] 咨询产生的 `gaps` 汇总为知识库扩容清单（`src/domain/kb-gaps.ts`、`src/web/KbGapSection.tsx`，挂在知识库面板末尾，可导出 markdown）
- [ ] AnalysisPanel 优化
- [x] SettingsForm 优化
	- [x] 接入外部权威源更新 llm 底层数据引擎（models.dev，构建期裁剪成内置快照 + CI 每日重建；`src/web/model-catalog.ts`、`scripts/sync-catalog.mjs`）
	- [x] 测试连接时更新可选择模型（`testConnection` 返回上游 `/models` 列表，与目录按 model id 合并）
	- [x] 思考强度与上下文窗口可调（档位由目录 `reasoning_options` 驱动；预算与输出上限改为语义档位，按 `limit.context − limit.output` 的比例推导）
	- [x] 服务商扩充到 7 家（DeepSeek / 智谱 / Moonshot / 阿里百炼 / MiniMax / SiliconFlow / OpenRouter），注册表唯一数据源为 `src/web/providers.json`
	- [ ] 用真实 API Key 验证思考档位的请求字段名（`src/web/reasoning-wire.ts` 标为未验证，验证后把 `REASONING_WIRE_VERIFIED` 置 true）
	- [ ] 为新接入的 5 家服务商补思考档位适配表（当前无适配表，UI 会隐藏该控件而不是给一个不生效的下拉）
- [x] 题单数据包（`docs/kb/packs/*.md`，见 `docs/kb/README.md`）
- [x] 教练知识库（技巧条目 + 题单数据包，注入分析 prompt）
- [x] 按训练目标分流建议（画像 `goal` 枚举 + `buildGoalSection`；蓝桥杯→洛谷单平台，XCPC→拓宽 CF/AtCoder/牛客并要求打比赛或 VP）
- [x] 比赛参与统计（`src/domain/contest.ts`：洛谷 `contest` + Codeforces `participantType`；AtCoder/QOJ/牛客标注为无法判定，不当作 0）
- [x] 建议只提一次（`src/domain/advice-ledger.ts`：已给建议台账进 prompt 与指纹）
- [x] 删除「重做旧题」类目（新题自然覆盖旧知识点，重做只消耗新鲜感）
- [x] 添加响应导出字段: `language` `time` `memory` `sourceCodeLength`（落为 `Submission.metrics`，见 `src/domain/code-habit.ts` 与 `docs/reference.md`「代码习惯（元数据层）」）
- [ ] 代码风格分析（先调研后实现，见下）
	- [ ] 调研各平台「本人提交源码」的登录态契约：洛谷 `GET /record/{id}`（`x-lentille-request: content-only`，字段 `currentData.record.sourceCode`）；Codeforces `user.status&includeSources`（仅本人账号，需 apiKey/apiSig 签名，或登录态抓 `/data/submitSource`）；AtCoder `/contests/{c}/submissions/{id}`（需登录，且 `robots.txt` 禁止抓取）；牛客 `view-submission`（需登录）
	- [ ] 决定抓取范围：建议「每平台最近 3 道**不同题目**，每题取**最后一次 AC**」，而不是「最近 3 次提交」——后者很可能全是同一道题的调试版本
	- [ ] 做成**独立入口**而非体检的勾选项：体检每周跑、风格是慢变量；且现有 `AnalysisResult` 的 schema 是为题目建议设计的
	- [ ] token 预算：按 `contextBudget` 夹取并显式降级（拿不到源码的平台要在 prompt 里写明，不得静默当作没有）；开关状态与源码哈希必须进分析指纹
	- [ ] 评估 token 预算与「只提一次」原则的交互：代码风格问题同样不该每轮重复提
	- [ ] XCPC 目标下才主动提示开启（队友需要读你的代码来 debug），其余目标不注入源码
	- [ ] ~~重新设计脱敏层~~：已确认不需要源码级脱敏。CF 提交源码本就公开可查（赛后任何人可看；老账号受信任参与者限制），洛谷 `record/:id` 登录后可读任意 uid。真正需要防的是 API Key 泄露与账号绑定，那是配置层的事，与源码无关
- [x] 补齐 `contextBudget` 对提交记录小节的约束（预算统一分配 + 按预算注入最近 N 条 + 超预算拦截，见「注入预算」）
- [ ] AtCoder / QOJ 的比赛判定（当前为盲区）
	- [ ] AtCoder：拉 `contests.json`（约 1MB）用 `start_epoch_second + duration_second` 做时间窗启发式；需评估赛后补交与 VP 的误判率
	- [ ] 牛客：`practice-coding` 主通道不带比赛 id，需 `problemId → contestId` 关联或逐场 `status-list&searchUserName`；团队赛提交本就不在个人档案内
- [x] 浏览器扩展分发（`scripts/pack-extension.mjs` → `dist/extension/`；CI 按 `extension/manifest.json` 版本自动建 `ext-v<版本>` Release 并附 zip，站点「设置 › 账号与画像 › 洛谷」主链接指向该资产，同源镜像作兜底）
	- [x] 站点主链接指向 Releases 资产而非 `latest`：页面写 v0.2.0 就一定拿到 v0.2.0 的包
	- [ ] 上架应用商店（**暂缓**，门槛高）：Chrome 需开发者账号一次性 $5 + 审核，Edge 免费、审核通常更快；同一份 zip 可直接上传，上架后把主按钮改为商店链接，Releases 与镜像保留作备用
	- [ ] 版本号统一：`package.json` 仍是 `0.0.0`，扩展版本在 `extension/manifest.json`（当前 `0.2.0`）——Releases 标签取的是后者，前者若长期不动会让「仓库版本」与「发出去的版本」两套口径并存
	- [ ] 上架材料（等真正要上架时再准备）：隐私说明（扩展只读取本人已登录页面的提交列表、不上传数据）与商店截图（洛谷记录页右下角面板）


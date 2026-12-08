# 项目代办清单

## Backlog
> 按优先级划分
- [x] 用户级数据导出（含导入恢复，见 README「用户级数据备份」）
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
- [ ] 添加响应导出字段: `language` `time` `memory` `sourceCodeLength`

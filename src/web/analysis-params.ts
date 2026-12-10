import { getCatalogId, type AIConfig } from './ai-providers';
import {
	contextBudgetForTier,
	maxTokensForTier,
	resolveModelSpec,
	type ModelSpec,
} from './model-catalog';
import { buildReasoningBody } from './reasoning-wire';

export type AnalysisParams = {
	spec: ModelSpec;
	/** 该档位下生效的注入预算，传给 prompt 组装 */
	contextBudget: number;
	/** 该档位下生效的输出上限；`undefined` 表示不发 `max_tokens` */
	maxTokens: number | undefined;
	/** 要合并进请求体的厂商特定字段；`undefined` 表示什么都不追加 */
	extraBody: Record<string, unknown> | undefined;
};

/**
 * 把用户配置推导成「本次请求实际生效的参数」。
 *
 * 预算与上限都按**档位**解析而不是绝对值：档位是可用窗口的比例，
 * 换模型后自动跟着走，不会出现「存的是 137000，切到小窗口模型后被夹到下限」
 * 这种界面上看不出来的漂移。
 *
 * 注意这里**没有**把 `spec.structuredOutput` 接到 `jsonMode` 上：目录里多数 GLM 型号
 * 标注为不支持结构化输出，而项目一直靠 `response_format: json_object` 保证可解析，
 * 据此关掉会直接引入回归。该开关留作显式能力，等实测确认后再启用。
 */
export function resolveAnalysisParams(config: AIConfig): AnalysisParams {
	const spec = resolveModelSpec(getCatalogId(config.providerId), config.model);

	return {
		spec,
		contextBudget: contextBudgetForTier(spec, config.contextBudgetTier),
		maxTokens: maxTokensForTier(spec, config.maxTokensTier),
		extraBody: buildReasoningBody(config.providerId, config.reasoningEffort),
	};
}

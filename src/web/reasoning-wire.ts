import { REASONING_OFF, type ReasoningChoice } from './model-catalog';

/**
 * 思考档位 → 请求体字段的厂商适配。
 *
 * ⚠️ **本表的线上字段名尚未用真实 API Key 验证。**
 * models.dev 只声明「该模型支持 effort 档位」，不声明厂商接受哪个字段名。
 * `reasoning_effort` 是 OpenAI 事实标准，`thinking: { type: 'disabled' }` 是
 * DeepSeek / 智谱文档里出现过的写法，但两者在 DeepSeek V4 与 GLM-5 系列上是否
 * 仍然成立、是否会被 400 拒绝，都需要实测确认后修正这里。
 *
 * 因此设计上刻意保守：
 * - 用户没有显式选择档位时**什么都不发**（`buildReasoningBody` 返回 `undefined`），
 *   行为与改动前完全一致；
 * - 目录里查不到规格的模型不暴露档位控件（见 `listReasoningChoices`），
 *   避免对未知模型瞎发字段。
 */

/** 适配表是否已通过真实请求验证。UI 据此提示「待验证」 */
export const REASONING_WIRE_VERIFIED = false;

type ReasoningWire = {
	/** effort 档位 → 请求体字段 */
	effort: (value: string) => Record<string, unknown>;
	/** 关闭推理 → 请求体字段 */
	off: () => Record<string, unknown>;
};

const OPENAI_COMPATIBLE_WIRE: ReasoningWire = {
	effort: (value) => ({ reasoning_effort: value }),
	off: () => ({ thinking: { type: 'disabled' } }),
};

const WIRES: Record<string, ReasoningWire> = {
	deepseek: OPENAI_COMPATIBLE_WIRE,
	zhipu: OPENAI_COMPATIBLE_WIRE,
};

/**
 * 该服务商是否有思考档位的请求适配。
 *
 * 没有适配表时 UI **不应**展示档位控件：目录只声明「模型支持 effort 档位」，
 * 不声明厂商接受哪个字段名，给一个点了不生效的下拉比不给更糟。
 */
export function hasReasoningWire(providerId: string): boolean {
	return WIRES[providerId] !== undefined;
}

/**
 * 把目录档位翻译成要合并进 `chat/completions` 请求体的字段。
 * 未选择档位、档位为空、或该服务商没有适配表时返回 `undefined`（不发任何字段）。
 */
export function buildReasoningBody(
	providerId: string,
	choice: ReasoningChoice | undefined,
): Record<string, unknown> | undefined {
	if (choice === undefined || choice.trim() === '') {
		return undefined;
	}

	const wire = WIRES[providerId];

	if (wire === undefined) {
		return undefined;
	}

	return choice === REASONING_OFF ? wire.off() : wire.effort(choice);
}

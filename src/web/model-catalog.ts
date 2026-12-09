import snapshot from './model-catalog.snapshot.json';

/**
 * 模型目录引擎。
 *
 * 数据来自 models.dev（OpenCode 团队维护的社区模型数据库），在**构建期**由
 * `scripts/sync-catalog.mjs` 裁剪成内置快照；浏览器运行时不再拉取上游——
 * 静态部署没有服务端裁剪，整包 704KB gzip 让每个用户每 24h 付一次并不划算，
 * 而目录本身的变化频率是天/周级。
 *
 * 「账号下实际有哪些模型可用」是另一回事，由设置面板直连厂商 `/models` 实时补齐
 * （见 `ai-providers.ts` 的 `testConnection`）。两者按 model id 在这里合并。
 *
 * 快照是生成物，不要手改：改 `scripts/sync-catalog.mjs` 后重新运行。
 */

export const CATALOG_SCHEMA_VERSION = 1;
export const CATALOG_SOURCE = 'https://models.dev/api.json';

/** 目录里查不到该模型时使用的保守上限（live 有、catalog 无的模型会落到这里） */
export const FALLBACK_CONTEXT_LIMIT = 128_000;
export const FALLBACK_OUTPUT_LIMIT = 16_384;

/** 思考档位里的特殊值：关闭推理。目录用 `toggle` 控制项表达这一能力 */
export const REASONING_OFF = 'off';

/** 其余取值来自目录的 `effort.values`，因此是开放集合而不是固定枚举 */
export type ReasoningChoice = string;

export type ModelStatus = 'alpha' | 'beta' | 'deprecated';

export type ReasoningOption =
	| { type: 'effort'; values: string[] }
	| { type: 'toggle' }
	| { type: 'budget_tokens'; min: number };

export type CatalogModel = {
	id: string;
	name: string;
	contextLimit: number;
	outputLimit: number;
	reasoning: boolean;
	reasoningOptions: ReasoningOption[];
	structuredOutput: boolean;
	status: ModelStatus | null;
	releaseDate: string | null;
};

export type CatalogProvider = {
	id: string;
	name: string;
	api: string | null;
	models: CatalogModel[];
};

export type ModelCatalog = {
	schemaVersion: number;
	source: string;
	generatedAt: string;
	providers: Record<string, CatalogProvider>;
};

/**
 * 某个具体模型的可用规格。`known: false` 表示目录里没有它（多半是刚发布、
 * 快照还没被 CI 刷新），此时各项上限都是保守默认值，UI 需要如实告知用户。
 */
export type ModelSpec = {
	id: string;
	name: string;
	known: boolean;
	contextLimit: number;
	outputLimit: number;
	reasoning: boolean;
	reasoningOptions: ReasoningOption[];
	structuredOutput: boolean;
	status: ModelStatus | null;
};

export type ModelOption = {
	id: string;
	label: string;
	spec: ModelSpec;
	/**
	 * 上游 `/models` 是否返回该模型。
	 * `null` 表示还没拉取过（此时下拉只展示目录内容）。
	 */
	available: boolean | null;
};

// ---------------------------------------------------------------------------
// 快照校验
// ---------------------------------------------------------------------------

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toPositiveInt(value: unknown): number | null {
	return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

function toStatus(value: unknown): ModelStatus | null {
	return value === 'alpha' || value === 'beta' || value === 'deprecated' ? value : null;
}

function toReasoningOptions(value: unknown): ReasoningOption[] {
	if (!Array.isArray(value)) {
		return [];
	}

	const options: ReasoningOption[] = [];

	for (const item of value) {
		if (!isObject(item)) {
			continue;
		}

		if (item.type === 'effort') {
			const values = Array.isArray(item.values)
				? item.values.filter((entry): entry is string => typeof entry === 'string' && entry !== '')
				: [];

			if (values.length > 0) {
				options.push({ type: 'effort', values });
			}
		} else if (item.type === 'toggle') {
			options.push({ type: 'toggle' });
		} else if (item.type === 'budget_tokens') {
			const min = toPositiveInt(item.min);

			if (min !== null) {
				options.push({ type: 'budget_tokens', min });
			}
		}
	}

	return options;
}

function toModel(value: unknown): CatalogModel | null {
	if (!isObject(value) || typeof value.id !== 'string' || value.id === '') {
		return null;
	}

	const contextLimit = toPositiveInt(value.contextLimit);

	if (contextLimit === null) {
		return null;
	}

	const outputLimit = toPositiveInt(value.outputLimit)
		?? Math.min(contextLimit, 8192);

	return {
		id: value.id,
		name: typeof value.name === 'string' && value.name !== '' ? value.name : value.id,
		contextLimit,
		outputLimit,
		reasoning: value.reasoning === true,
		reasoningOptions: toReasoningOptions(value.reasoningOptions),
		structuredOutput: value.structuredOutput === true,
		status: toStatus(value.status),
		releaseDate: typeof value.releaseDate === 'string' ? value.releaseDate : null,
	};
}

/**
 * 逐字段校验快照，丢弃不合法的条目而不是抛错：
 * 快照是生成物，一旦脚本或上游 schema 变动，界面应当退化成「规格未知」而不是白屏。
 */
function normalizeCatalog(value: unknown): ModelCatalog {
	const providers: Record<string, CatalogProvider> = {};

	if (isObject(value) && isObject(value.providers)) {
		for (const [id, raw] of Object.entries(value.providers)) {
			if (!isObject(raw) || !Array.isArray(raw.models)) {
				continue;
			}

			const models = raw.models
				.map(toModel)
				.filter((model): model is CatalogModel => model !== null);

			if (models.length === 0) {
				continue;
			}

			providers[id] = {
				id,
				name: typeof raw.name === 'string' && raw.name !== '' ? raw.name : id,
				api: typeof raw.api === 'string' && raw.api !== '' ? raw.api : null,
				models,
			};
		}
	}

	return {
		schemaVersion: toPositiveInt(isObject(value) ? value.schemaVersion : null)
			?? CATALOG_SCHEMA_VERSION,
		source: typeof value === 'object' && value !== null && typeof (value as { source?: unknown }).source === 'string'
			? (value as { source: string }).source
			: CATALOG_SOURCE,
		generatedAt: isObject(value) && typeof value.generatedAt === 'string' ? value.generatedAt : '',
		providers,
	};
}

let cached: ModelCatalog | null = null;

/** 内置目录。同步返回——快照随 bundle 一起发布，不需要异步加载态 */
export function getCatalog(): ModelCatalog {
	cached ??= normalizeCatalog(snapshot);

	return cached;
}

export function getCatalogModels(catalogId: string): CatalogModel[] {
	return getCatalog().providers[catalogId]?.models ?? [];
}

export function findCatalogModel(catalogId: string, modelId: string): CatalogModel | undefined {
	return getCatalogModels(catalogId).find((model) => model.id === modelId);
}

/** 目录里查不到时返回保守默认规格，绝不返回 `undefined`——调用方不必到处判空 */
export function resolveModelSpec(catalogId: string, modelId: string): ModelSpec {
	const found = findCatalogModel(catalogId, modelId);

	if (found !== undefined) {
		return {
			id: found.id,
			name: found.name,
			known: true,
			contextLimit: found.contextLimit,
			outputLimit: found.outputLimit,
			reasoning: found.reasoning,
			reasoningOptions: found.reasoningOptions,
			structuredOutput: found.structuredOutput,
			status: found.status,
		};
	}

	return {
		id: modelId,
		name: modelId,
		known: false,
		contextLimit: FALLBACK_CONTEXT_LIMIT,
		outputLimit: FALLBACK_OUTPUT_LIMIT,
		// 未知模型的推理控制项一律不暴露：发错字段可能让整个请求 400
		reasoning: false,
		reasoningOptions: [],
		// 保持与既有行为一致（一直在发 response_format: json_object）
		structuredOutput: true,
		status: null,
	};
}

// ---------------------------------------------------------------------------
// 思考档位
// ---------------------------------------------------------------------------

/**
 * 该模型可选的思考档位。空数组表示「不可调」，UI 应隐藏控件。
 *
 * 档位完全由目录驱动，不要在这里硬编码 low/medium/high——各厂商的档位并不一致：
 * DeepSeek V4 是 low/high/max，GLM-5.2 只有 high/max，OpenAI o3 是 low/medium/high。
 */
export function listReasoningChoices(spec: ModelSpec): ReasoningChoice[] {
	if (!spec.reasoning) {
		return [];
	}

	const choices: ReasoningChoice[] = [];

	for (const option of spec.reasoningOptions) {
		if (option.type === 'toggle') {
			choices.push(REASONING_OFF);
		} else if (option.type === 'effort') {
			choices.push(...option.values);
		}
	}

	return [...new Set(choices)];
}

const EFFORT_LABELS: Record<string, string> = {
	none: '无',
	minimal: '最低',
	low: '低',
	medium: '中',
	high: '高',
	xhigh: '极高',
	max: '最高',
};

export function reasoningChoiceLabel(choice: ReasoningChoice): string {
	if (choice === REASONING_OFF) {
		return '关闭推理';
	}

	const label = EFFORT_LABELS[choice];

	return label === undefined ? choice : `${label}（${choice}）`;
}

// ---------------------------------------------------------------------------
// 上下文预算与输出上限
// ---------------------------------------------------------------------------

/** 注入预算下限：再低就装不下系统提示与提交记录了 */
export const MIN_CONTEXT_BUDGET = 8_000;
/** 默认只吃一半可用窗口，给输出与估算误差留余量 */
export const DEFAULT_CONTEXT_BUDGET_RATIO = 0.5;

export type ContextBudgetBounds = {
	min: number;
	max: number;
	default: number;
};

/**
 * 客户端改不了服务端的上下文窗口，只能预算自己发出去的内容，
 * 所以这里的「上下文窗口」= 输入侧可用预算 = 上下文窗口 − 输出上限。
 *
 * 例外：目录里有一批模型把 `outputLimit` 标成与 `contextLimit` 相同
 * （上游没给独立的输出上限）。直接用 `ctx − out` 会算出 **0 预算**，
 * 而 0 在下游一律被当成「没有预算约束」——结果是这些模型上既不裁剪提交记录、
 * 也不收紧题单展开，反而是预算最松的一档。这里对这种退化情况按
 * 「输出最多占一半窗口」预留，保证预算恒为正。
 */
export function contextBudgetBounds(spec: ModelSpec): ContextBudgetBounds {
	const reservedOutput = spec.outputLimit >= spec.contextLimit
		? Math.floor(spec.contextLimit * DEFAULT_CONTEXT_BUDGET_RATIO)
		: spec.outputLimit;
	const max = Math.max(0, spec.contextLimit - reservedOutput);

	return {
		min: Math.min(max, MIN_CONTEXT_BUDGET),
		max,
		default: Math.floor(max * DEFAULT_CONTEXT_BUDGET_RATIO),
	};
}

/**
 * 预算档位。
 *
 * 存档位而不是裸 token 数：档位按模型窗口的**比例**推导，换模型后自动跟着走。
 * 如果存 `137000` 这样的绝对值，用户从 128k 窗口的模型切到 1M 窗口的模型时，
 * 那个数字会悄悄从「充分」变成「省」，而界面上看不出任何变化。
 */
export type BudgetTier = 'auto' | 'low' | 'balanced' | 'full';

export const BUDGET_TIERS: readonly BudgetTier[] = ['auto', 'low', 'balanced', 'full'];

export const DEFAULT_BUDGET_TIER: BudgetTier = 'auto';

/** 档位占可用窗口的比例；`auto` 走 `DEFAULT_CONTEXT_BUDGET_RATIO` */
const TIER_RATIOS: Record<Exclude<BudgetTier, 'auto'>, number> = {
	low: 0.25,
	balanced: 0.5,
	full: 1,
};

export const CONTEXT_TIER_LABELS: Record<BudgetTier, string> = {
	auto: '自动',
	low: '省',
	balanced: '均衡',
	full: '充分',
};

export const OUTPUT_TIER_LABELS: Record<BudgetTier, string> = {
	auto: '跟随厂商默认',
	low: '简短',
	balanced: '适中',
	full: '充分',
};

export function isBudgetTier(value: unknown): value is BudgetTier {
	return typeof value === 'string' && (BUDGET_TIERS as readonly string[]).includes(value);
}

/** 该档位下实际生效的注入预算（token） */
export function contextBudgetForTier(
	spec: ModelSpec,
	tier: BudgetTier = DEFAULT_BUDGET_TIER,
): number {
	const bounds = contextBudgetBounds(spec);

	if (bounds.max <= 0) {
		return 0;
	}

	const ratio = tier === 'auto' ? DEFAULT_CONTEXT_BUDGET_RATIO : TIER_RATIOS[tier];

	return Math.min(bounds.max, Math.max(bounds.min, Math.floor(bounds.max * ratio)));
}

/**
 * 该档位下实际生效的输出上限（token）。
 * `auto` 返回 `undefined`——**不要**默认填目录上限：只在用户显式选择档位时才发
 * `max_tokens`，避免给没验证过该字段的厂商引入新的 400。
 */
export function maxTokensForTier(
	spec: ModelSpec,
	tier: BudgetTier = DEFAULT_BUDGET_TIER,
): number | undefined {
	if (tier === 'auto') {
		return undefined;
	}

	const limit = Math.max(1, spec.outputLimit);

	return Math.min(limit, Math.max(1, Math.floor(limit * TIER_RATIOS[tier])));
}

// ---------------------------------------------------------------------------
// 下拉选项合并
// ---------------------------------------------------------------------------

function optionLabel(spec: ModelSpec): string {
	const name = spec.name === spec.id ? spec.id : `${spec.name}（${spec.id}）`;

	if (!spec.known) {
		return `${name} · 规格未知`;
	}

	if (spec.status === 'deprecated') {
		return `${name} · 已弃用`;
	}

	return name;
}

/**
 * 合并目录与上游 `/models`：
 *
 * - 目录 ∩ live → 正常展示，带完整规格
 * - live − 目录 → 展示但标「规格未知」（新模型，快照还没刷新）
 * - 目录 − live → 不展示（账号下不可用）
 * - 已选但不在 live 里 → 仍然保留并标为不可用，**不静默重置**——
 *   用户可能只是 Key 权限变了，悄悄把值改成别的模型更难排查。
 *
 * `liveIds` 为 `null` 表示尚未拉取，此时退化为纯目录。
 */
export function mergeModelOptions(input: {
	catalogId: string;
	liveIds: readonly string[] | null;
	selectedId: string;
}): ModelOption[] {
	const catalogModels = getCatalogModels(input.catalogId);
	const catalogIds = new Set(catalogModels.map((model) => model.id));
	const options: ModelOption[] = [];
	const seen = new Set<string>();

	const push = (id: string, available: boolean | null) => {
		if (seen.has(id)) {
			return;
		}

		seen.add(id);
		const spec = resolveModelSpec(input.catalogId, id);

		options.push({ id, label: optionLabel(spec), spec, available });
	};

	if (input.liveIds === null) {
		for (const model of catalogModels) {
			push(model.id, null);
		}
	} else {
		const live = new Set(input.liveIds);

		for (const model of catalogModels) {
			if (live.has(model.id)) {
				push(model.id, true);
			}
		}

		for (const id of [...input.liveIds].sort((left, right) => left.localeCompare(right))) {
			if (!catalogIds.has(id)) {
				push(id, true);
			}
		}
	}

	if (input.selectedId !== '' && !seen.has(input.selectedId)) {
		push(input.selectedId, input.liveIds === null ? null : false);
	}

	return options;
}

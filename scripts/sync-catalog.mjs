#!/usr/bin/env node
/**
 * 从 models.dev 拉取模型目录，按本项目已注册的服务商裁剪后写入内置快照。
 *
 * 为什么是构建期而不是运行时：本项目部署在 GitHub Pages（纯静态、无服务端），
 * 浏览器直连 models.dev 只能整包下载（原始 6.7MB / gzip 704KB，且不支持按厂商过滤），
 * 等于让每个用户每 24h 付一次 704KB。而目录数据的变化频率是天/周级，
 * 每天 CI 重建一次已经等价于「实时」。真正需要分钟级新鲜度的是「账号下有哪些模型可用」，
 * 那由设置面板直连厂商 `/models` 解决（见 `src/web/ai-providers.ts` 的 `testConnection`）。
 *
 * 用法：
 *   node scripts/sync-catalog.mjs            # 拉取失败时保留旧快照、退出码 0（不阻断 CI 构建）
 *   node scripts/sync-catalog.mjs --strict   # 拉取失败即非零退出（本地排查用）
 *
 * 快照里的 `generatedAt` 只在模型数据实际变化时才更新，避免每次运行都产生无意义 diff。
 */

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const SOURCE_URL = 'https://models.dev/api.json';
const SCHEMA_VERSION = 1;
const OUTPUT = resolve(
	dirname(fileURLToPath(import.meta.url)),
	'../src/web/model-catalog.snapshot.json',
);
const PROVIDERS = resolve(
	dirname(fileURLToPath(import.meta.url)),
	'../src/web/providers.json',
);

/**
 * 要收录的服务商 id 直接读 `src/web/providers.json`——那是注册表的唯一数据源，
 * 界面（`ai-providers.ts`）与本脚本都从它取，避免「加一家要改两处」的漂移。
 */
async function readCatalogIds() {
	const registry = JSON.parse(await readFile(PROVIDERS, 'utf8'));

	if (!Array.isArray(registry) || registry.length === 0) {
		throw new Error('providers.json 不是非空数组');
	}

	return registry.map((entry) => {
		if (typeof entry?.catalogId !== 'string' || entry.catalogId === '') {
			throw new Error(`providers.json 里的条目缺少 catalogId：${JSON.stringify(entry)}`);
		}

		return entry.catalogId;
	});
}

const STATUSES = new Set(['alpha', 'beta', 'deprecated']);

function isObject(value) {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toPositiveInt(value) {
	return Number.isInteger(value) && value > 0 ? value : null;
}

/** 只保留 `effort` / `toggle` / `budget_tokens` 三类控制项，其余形态直接丢弃 */
function toReasoningOptions(raw) {
	if (!Array.isArray(raw)) {
		return [];
	}

	const options = [];

	for (const item of raw) {
		if (!isObject(item)) {
			continue;
		}

		if (item.type === 'effort') {
			const values = Array.isArray(item.values)
				? item.values.filter((value) => typeof value === 'string' && value !== '')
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

function toModel(raw) {
	if (!isObject(raw) || typeof raw.id !== 'string' || raw.id === '') {
		return null;
	}

	// 上下文窗口是本项目最关键的字段（决定注入预算），缺失或为 0 的条目一律丢弃：
	// 多半是 embedding / 图像这类非对话模型，出现在下拉里只会误导用户。
	const contextLimit = toPositiveInt(isObject(raw.limit) ? raw.limit.context : null);
	const outputLimit = toPositiveInt(isObject(raw.limit) ? raw.limit.output : null);

	if (contextLimit === null) {
		return null;
	}

	const modalities = isObject(raw.modalities) ? raw.modalities : {};

	if (Array.isArray(modalities.output) && !modalities.output.includes('text')) {
		return null;
	}

	return {
		id: raw.id,
		name: typeof raw.name === 'string' && raw.name !== '' ? raw.name : raw.id,
		contextLimit,
		// 目录偶尔缺 output；用上下文窗口兜底，保证 max_tokens 上限始终有意义
		outputLimit: outputLimit ?? Math.min(contextLimit, 8192),
		reasoning: raw.reasoning === true,
		reasoningOptions: toReasoningOptions(raw.reasoning_options),
		structuredOutput: raw.structured_output === true,
		status: STATUSES.has(raw.status) ? raw.status : null,
		releaseDate: typeof raw.release_date === 'string' ? raw.release_date : null,
	};
}

function toProvider(catalogId, raw) {
	if (!isObject(raw) || !isObject(raw.models)) {
		return null;
	}

	const models = Object.values(raw.models)
		.map(toModel)
		.filter((model) => model !== null)
		// 新的在前：下拉默认项即最新模型；同日按 id 升序，保证输出稳定可比对
		.sort((left, right) => (
			(right.releaseDate ?? '').localeCompare(left.releaseDate ?? '')
			|| left.id.localeCompare(right.id)
		));

	if (models.length === 0) {
		return null;
	}

	return {
		id: catalogId,
		name: typeof raw.name === 'string' && raw.name !== '' ? raw.name : catalogId,
		api: typeof raw.api === 'string' && raw.api !== '' ? raw.api : null,
		models,
	};
}

function buildSnapshot(payload, catalogIds) {
	if (!isObject(payload)) {
		throw new Error('models.dev 返回的不是 JSON 对象');
	}

	const providers = {};

	// 快照按 **models.dev 的服务商 id** 建键，与 `AIProvider.catalogId` 一一对应
	for (const catalogId of catalogIds) {
		const provider = toProvider(catalogId, payload[catalogId]);

		if (provider !== null) {
			providers[catalogId] = provider;
		}
	}

	const missing = catalogIds.filter((id) => providers[id] === undefined);

	if (missing.length > 0) {
		throw new Error(`models.dev 缺少这些服务商的可用模型：${missing.join('、')}`);
	}

	return {
		schemaVersion: SCHEMA_VERSION,
		source: SOURCE_URL,
		generatedAt: new Date().toISOString(),
		providers,
	};
}

/**
 * 每个模型压成一行：既比整体 pretty-print 小得多（OpenRouter 一家就有 360+ 个模型），
 * 又保持「一行一个模型」，目录更新时 diff 仍然可读。
 */
function serialize(snapshot) {
	const lines = [
		'{',
		`\t"schemaVersion": ${JSON.stringify(snapshot.schemaVersion)},`,
		`\t"source": ${JSON.stringify(snapshot.source)},`,
		`\t"generatedAt": ${JSON.stringify(snapshot.generatedAt)},`,
		'\t"providers": {',
	];

	const entries = Object.entries(snapshot.providers);

	entries.forEach(([id, provider], index) => {
		const isLast = index === entries.length - 1;

		lines.push(`\t\t${JSON.stringify(id)}: {`);
		lines.push(`\t\t\t"id": ${JSON.stringify(provider.id)},`);
		lines.push(`\t\t\t"name": ${JSON.stringify(provider.name)},`);
		lines.push(`\t\t\t"api": ${JSON.stringify(provider.api)},`);
		lines.push('\t\t\t"models": [');

		provider.models.forEach((model, modelIndex) => {
			const tail = modelIndex === provider.models.length - 1 ? '' : ',';
			lines.push(`\t\t\t\t${JSON.stringify(model)}${tail}`);
		});

		lines.push('\t\t\t]');
		lines.push(`\t\t}${isLast ? '' : ','}`);
	});

	lines.push('\t}');
	lines.push('}');

	return `${lines.join('\n')}\n`;
}

/** 忽略 generatedAt 比较模型数据：数据没变就不重写文件 */
function sameModels(left, right) {
	return JSON.stringify(left.providers) === JSON.stringify(right.providers)
		&& left.schemaVersion === right.schemaVersion
		&& left.source === right.source;
}

async function readExisting() {
	try {
		return JSON.parse(await readFile(OUTPUT, 'utf8'));
	} catch {
		return null;
	}
}

async function main() {
	const strict = process.argv.includes('--strict');

	try {
		const response = await fetch(SOURCE_URL, {
			headers: { accept: 'application/json' },
			signal: AbortSignal.timeout(30_000),
		});

		if (!response.ok) {
			throw new Error(`HTTP ${response.status}`);
		}

		const snapshot = buildSnapshot(await response.json(), await readCatalogIds());
		const existing = await readExisting();

		if (existing !== null && sameModels(existing, snapshot)) {
			const total = Object.values(snapshot.providers)
				.reduce((sum, provider) => sum + provider.models.length, 0);
			console.log(`[sync-catalog] 目录无变化（${total} 个模型），保留现有快照。`);
			return;
		}

		await writeFile(OUTPUT, serialize(snapshot), 'utf8');

		for (const provider of Object.values(snapshot.providers)) {
			console.log(`[sync-catalog] ${provider.id}：${provider.models.length} 个模型`);
		}
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		const existing = await readExisting();

		if (existing !== null) {
			console.warn(`[sync-catalog] 拉取失败（${reason}），沿用仓库内现有快照。`);
		} else {
			console.error(`[sync-catalog] 拉取失败（${reason}），且仓库内没有可回退的快照。`);
		}

		if (strict || existing === null) {
			process.exitCode = 1;
		}
	}
}

await main();

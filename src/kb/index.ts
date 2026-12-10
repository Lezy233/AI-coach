import { parsePackMarkdown, parseTipMarkdown } from '../domain/kb-markdown';
import { computeKbVersion, parseKnowledgeBase } from '../domain/kb';

/**
 * 教练知识库单例：随仓库分发的静态数据，模块加载时完成收窄与版本计算。
 *
 * 数据来源全部是 `docs/kb/` 下的 markdown 文档，按目录自动发现：
 * - `docs/kb/tips/*.md`：技巧条目，一个文件一条，正文即文档正文；
 * - `docs/kb/packs/*.md`：题单数据包，一个文件一个题单。
 *
 * 用 `import.meta.glob` 而不是手写 import 清单，新增条目只需放入新文档，
 * 不必改本文件——文档目录即知识库目录，避免「文件存在但忘记注册」。
 *
 * 之所以在这里（而不是在领域层）持有单例：领域层只出类型与纯函数，
 * 由装配层负责把静态文档收窄成合法值，依赖方向始终是 kb → domain。
 */

const TIP_DOCUMENTS = import.meta.glob<string>('../../docs/kb/tips/*.md', {
	query: '?raw',
	import: 'default',
	eager: true,
});

const PACK_DOCUMENTS = import.meta.glob<string>('../../docs/kb/packs/*.md', {
	query: '?raw',
	import: 'default',
	eager: true,
});

/** glob 的 key 是相对路径，报错信息里统一成仓库内路径，便于定位 */
function toSourceLabel(path: string): string {
	const marker = path.indexOf('docs/');

	return marker === -1 ? path : path.slice(marker);
}

/** key 排序后再解析，保证条目顺序与文件系统返回顺序无关 */
function documentPaths(documents: Record<string, string>): string[] {
	const paths = Object.keys(documents).sort();

	if (paths.length === 0) {
		throw new Error('知识库文档为空：请检查 docs/kb/ 下的 markdown 文件');
	}

	return paths;
}

const tips = documentPaths(TIP_DOCUMENTS).map((path) => (
	parseTipMarkdown(TIP_DOCUMENTS[path], toSourceLabel(path))
));

const packs = documentPaths(PACK_DOCUMENTS).map((path) => (
	parsePackMarkdown(PACK_DOCUMENTS[path], toSourceLabel(path))
));

export const knowledgeBase = parseKnowledgeBase({ tips, packs });

/**
 * 知识库内容哈希，进分析指纹用。
 * 只在模块加载时算一次——知识库是常量，运行时不会变。
 */
export const KB_VERSION = computeKbVersion(knowledgeBase);

/**
 * 扩展下载入口用到的两类信息：产物 URL 与 `extension-package.json` 的解析。
 *
 * 独立成模块的理由与项目里其它 `*-store` / `*-format` 一致：组件只负责渲染，
 * 能被单测覆盖的解析逻辑不混在 JSX 里。
 *
 * URL 一律相对 `document.baseURI` 解析，站点部署在项目子路径（`/AI-coach/`）
 * 或用户自定义域名下都能拿到同一个文件，不需要额外配置 base 路径。
 */

export type ExtensionPackageInfo = {
  /** 扩展版本，来自 `extension/manifest.json` */
  version: string
  /** zip 文件名（不含目录），下载链接由它拼出 */
  zip: string
  bytes: number
  /** 包内文件数，含 README.txt */
  files: number
  builtAt: string
  sha256: string
}

/** 产物目录：`dist/extension/`，与站点同源发布 */
const PACKAGE_DIR = 'extension'

/** 包内说明文件名对应的固定入口（打包脚本产出） */
export const PACKAGE_INFO_FILE = 'extension-package.json'

export function extensionPackageUrl(file: string, base: string): string {
  return new URL(`${PACKAGE_DIR}/${file}`, base).toString()
}

export function formatPackageSize(bytes: number): string {
  return bytes < 1024 ? `${String(bytes)} B` : `${String(Math.round(bytes / 1024))} KB`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readText(record: Record<string, unknown>, key: string): string {
  const value = record[key]

  return typeof value === 'string' ? value.trim() : ''
}

/**
 * 解析下载元数据。
 *
 * 严格到「任一项不合规就整份丢弃」：这是页面用来渲染下载按钮的数据，
 * 宁可不显示按钮，也不显示一个指向不存在文件的链接。
 * `zip` 额外限制成纯文件名，避免元数据把下载指向包外的路径。
 */
export function parseExtensionPackageInfo(raw: unknown): ExtensionPackageInfo | null {
  if (!isRecord(raw)) {
    return null
  }

  const version = readText(raw, 'version')
  const zip = readText(raw, 'zip')
  const builtAt = readText(raw, 'builtAt')
  const sha256 = readText(raw, 'sha256')
  const bytes = raw['bytes']
  const files = raw['files']

  if (version === '' || builtAt === '' || sha256 === '') {
    return null
  }

  if (!/^[A-Za-z0-9._-]+\.zip$/.test(zip)) {
    return null
  }

  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null
  }

  if (typeof files !== 'number' || !Number.isInteger(files) || files <= 0) {
    return null
  }

  return { version, zip, bytes, files, builtAt, sha256 }
}

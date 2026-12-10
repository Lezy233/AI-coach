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
  /** zip 文件名（不含目录），同源镜像链接由它拼出 */
  zip: string
  bytes: number
  /** 包内文件数，含 README.txt */
  files: number
  builtAt: string
  sha256: string
  /** Releases 标签，形如 `ext-v0.2.0`；识别不到仓库时为空串 */
  releaseTag: string
  /** GitHub Releases 里的对应压缩包地址；识别不到仓库或地址不合规时为 null */
  releaseUrl: string | null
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

/**
 * 下载链路：主链接指向 Releases 里的对应压缩包，同源镜像作为备选。
 *
 * 主链接失效（Release 还没生成、被删、仓库改名）时用户仍能装上，这是把
 * 镜像留在页面上的唯一理由；仓库识别不到时主链接直接退化为镜像。
 */
export type DownloadTargets = {
  primary: string
  /** 与主链接不同源的镜像地址；主链接本身就是镜像时为 null */
  mirror: string | null
}

export function resolveDownloadTargets(info: ExtensionPackageInfo, base: string): DownloadTargets {
  const mirror = extensionPackageUrl(info.zip, base)

  return info.releaseUrl === null
    ? { primary: mirror, mirror: null }
    : { primary: info.releaseUrl, mirror }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readText(record: Record<string, unknown>, key: string): string {
  const value = record[key]

  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Releases 地址必须是 github.com 上的 https 绝对地址。
 *
 * 不校验的话，一份被篡改的元数据就能把下载按钮指向任意站点——页面没有服务端，
 * 这是唯一能守住的地方。不合规时降级为 null（退回镜像），而不是整份丢弃：
 * 其余字段仍然可用，没必要因为一个可选字段让按钮消失。
 */
function readReleaseUrl(record: Record<string, unknown>): string | null {
  const raw = readText(record, 'releaseUrl')

  if (raw === '') {
    return null
  }

  try {
    const url = new URL(raw)

    return url.protocol === 'https:' && url.hostname === 'github.com' ? url.toString() : null
  } catch {
    return null
  }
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

  return {
    version,
    zip,
    bytes,
    files,
    builtAt,
    sha256,
    releaseTag: readText(raw, 'releaseTag'),
    releaseUrl: readReleaseUrl(raw),
  }
}

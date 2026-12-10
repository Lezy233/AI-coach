import { describe, expect, it } from 'vitest'
import {
  extensionPackageUrl,
  formatPackageSize,
  parseExtensionPackageInfo,
  resolveDownloadTargets,
} from './extension-package'

const VALID = {
  version: '0.2.0',
  zip: 'ai-coach-extension.zip',
  bytes: 9651,
  files: 3,
  builtAt: '2026-12-10T06:54:00.000Z',
  sha256: 'e4d153b96d54865a',
  releaseTag: 'ext-v0.2.0',
  releaseUrl: 'https://github.com/Lezy233/AI-coach/releases/download/ext-v0.2.0/ai-coach-extension.zip',
}

const BASE = 'https://lezy233.github.io/AI-coach/'

describe('扩展下载链接', () => {
  it('按站点 base 解析，兼容项目子路径与根域名', () => {
    expect(extensionPackageUrl('ai-coach-extension.zip', 'https://lezy233.github.io/AI-coach/')).toBe(
      'https://lezy233.github.io/AI-coach/extension/ai-coach-extension.zip',
    )
    expect(extensionPackageUrl('extension-package.json', 'https://example.com/')).toBe(
      'https://example.com/extension/extension-package.json',
    )
  })

  it('体积按 KB 取整，小包退回字节', () => {
    expect(formatPackageSize(9651)).toBe('9 KB')
    expect(formatPackageSize(512)).toBe('512 B')
  })
})

describe('下载链路', () => {
  it('主链接指向 Releases 里的对应压缩包，镜像留在同源路径', () => {
    const info = parseExtensionPackageInfo(VALID)

    expect(info).not.toBeNull()
    expect(resolveDownloadTargets(info!, BASE)).toEqual({
      primary: VALID.releaseUrl,
      mirror: `${BASE}extension/${VALID.zip}`,
    })
  })

  it('识别不到仓库时主链接退化为镜像，且不再重复渲染第二个链接', () => {
    const withoutRelease = parseExtensionPackageInfo({ ...VALID, releaseUrl: null })

    expect(withoutRelease).not.toBeNull()
    expect(resolveDownloadTargets(withoutRelease!, BASE)).toEqual({
      primary: `${BASE}extension/${VALID.zip}`,
      mirror: null,
    })
  })
})

describe('扩展包元数据解析', () => {
  it('接受打包脚本产出的结构', () => {
    expect(parseExtensionPackageInfo(VALID)).toEqual(VALID)
  })

  it('任一项缺失或类型不符都整份丢弃', () => {
    expect(parseExtensionPackageInfo(null)).toBeNull()
    expect(parseExtensionPackageInfo([])).toBeNull()
    expect(parseExtensionPackageInfo({ ...VALID, version: '' })).toBeNull()
    expect(parseExtensionPackageInfo({ ...VALID, bytes: 0 })).toBeNull()
    expect(parseExtensionPackageInfo({ ...VALID, bytes: '9651' })).toBeNull()
    expect(parseExtensionPackageInfo({ ...VALID, files: 1.5 })).toBeNull()
    expect(parseExtensionPackageInfo({ ...VALID, sha256: '' })).toBeNull()
    expect(parseExtensionPackageInfo({ ...VALID, builtAt: undefined })).toBeNull()
  })

  it('只接受纯 zip 文件名，避免元数据把下载指向包外', () => {
    expect(parseExtensionPackageInfo({ ...VALID, zip: '../secret.zip' })).toBeNull()
    expect(parseExtensionPackageInfo({ ...VALID, zip: 'https://evil.example/x.zip' })).toBeNull()
    expect(parseExtensionPackageInfo({ ...VALID, zip: 'readme.txt' })).toBeNull()
  })

  it('Releases 地址只认 github.com 的 https 绝对地址，不合规时降级为 null', () => {
    const url = (releaseUrl: unknown) =>
      parseExtensionPackageInfo({ ...VALID, releaseUrl })?.releaseUrl ?? null

    expect(url(VALID.releaseUrl)).toBe(VALID.releaseUrl)
    expect(url('http://github.com/Lezy233/AI-coach/releases/download/ext-v0.2.0/x.zip')).toBeNull()
    expect(url('https://evil.example/x.zip')).toBeNull()
    expect(url('/releases/download/x.zip')).toBeNull()
    expect(url(undefined)).toBeNull()
  })
})

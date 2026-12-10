import { describe, expect, it } from 'vitest'
import {
  extensionPackageUrl,
  formatPackageSize,
  parseExtensionPackageInfo,
} from './extension-package'

const VALID = {
  version: '0.2.0',
  zip: 'ai-coach-extension.zip',
  bytes: 9651,
  files: 3,
  builtAt: '2026-12-10T06:54:00.000Z',
  sha256: 'e4d153b96d54865a',
}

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
})

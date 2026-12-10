import { useEffect, useState } from 'react'
import {
  formatPackageSize,
  PACKAGE_INFO_FILE,
  parseExtensionPackageInfo,
  extensionPackageUrl,
  resolveDownloadTargets,
  type ExtensionPackageInfo,
} from './extension-package'
import { Note } from './Note'

/**
 * 扩展下载入口，挂在「账号绑定 › 洛谷」。
 *
 * 洛谷与 QOJ / 牛客没有可跨域调用的提交接口，只能由扩展在登录态下抓取，
 * 所以这个按钮不是「可选增强」，而是这条数据链路的起点——没有它，
 * 用户唯一的选择就是自己 clone 仓库再 `pnpm build:extension`。
 *
 * 主链接指向 GitHub Releases 里对应版本的压缩包（项目 Releases 页也能直接找到），
 * 同源镜像留作备选：Release 未生成或被删时，用户仍然装得上。
 *
 * 元数据在挂载时按需拉取：拿不到就说明这份构建没打包扩展（本地 dev），
 * 此时只展示安装步骤、不展示一个必然 404 的链接。
 */

type State =
  | { status: 'checking' }
  | { status: 'ready'; info: ExtensionPackageInfo }
  | { status: 'unavailable' }

export function ExtensionDownload() {
  const [state, setState] = useState<State>({ status: 'checking' })

  useEffect(() => {
    const controller = new AbortController()

    void (async () => {
      try {
        const response = await fetch(extensionPackageUrl(PACKAGE_INFO_FILE, document.baseURI), {
          signal: controller.signal,
          cache: 'no-cache',
        })

        if (!response.ok) {
          throw new Error(`HTTP ${String(response.status)}`)
        }

        const info = parseExtensionPackageInfo(await response.json())

        if (info === null) {
          throw new Error('元数据不合规')
        }

        if (!controller.signal.aborted) {
          setState({ status: 'ready', info })
        }
      } catch {
        if (!controller.signal.aborted) {
          setState({ status: 'unavailable' })
        }
      }
    })()

    return () => {
      controller.abort()
    }
  }, [])

  const info = state.status === 'ready' ? state.info : null
  const targets = info === null ? null : resolveDownloadTargets(info, document.baseURI)

  return (
    <div className="extension-download">
      {info !== null && targets !== null && (
        <>
          <a className="settings-secondary extension-download-link" href={targets.primary} download={info.zip}>
            下载扩展 v{info.version}（zip，{formatPackageSize(info.bytes)}）
          </a>

          {targets.mirror !== null && (
            <a className="extension-mirror" href={targets.mirror} download={info.zip}>
              本站镜像下载（GitHub 打不开时用）
            </a>
          )}
        </>
      )}

      {state.status === 'unavailable' && (
        <p className="account-status" data-kind="error">
          这份构建没有附带扩展包（本地开发产物）。下载入口只在 `pnpm build:release` 的产物里生效。
        </p>
      )}

      <Note summary="扩展怎么装">
        <ol className="extension-steps">
          <li>下载后解压到一个固定目录（例如「文档 / AI-Coach-扩展」）。扩展直接从该目录加载，删掉即失效。</li>
          <li>
            打开 <code>chrome://extensions</code>（Edge 为 <code>edge://extensions</code>），
            开启右上角「开发者模式」。
          </li>
          <li>点「加载已解压的扩展程序」，选中解压出来的目录（里面有 manifest.json 的那一层）。</li>
          <li>
            登录洛谷，打开任意 <code>/record/</code> 页面，右下角出现 AI Coach 面板；
            抓取后导出 JSON，回到「设置 › 数据」导入。
          </li>
        </ol>

        <p>
          每个版本都同时挂在项目的 Releases 页（标签 <code>ext-v{info?.version ?? 'x.y.z'}</code>），
          主链接就是 Releases 里的那份压缩包。这样装的是「未打包」扩展，不会自动更新：
          上面的版本号比你已装的新时，重新下载覆盖同名目录，再到扩展管理页点一次「重新加载」即可。
          扩展暂未上架应用商店，因此没有一键安装。
        </p>
      </Note>
    </div>
  )
}

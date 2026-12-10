import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { createZip } from './zip.mjs'

/**
 * 把 `dist-extension/` 打成可下载的 zip，放进 `dist/extension/`。
 *
 * 为什么要这一步：MV3 扩展没法靠网页直接安装，用户必须拿到一个解压后的目录
 * （开发者模式 + 加载已解压）或商店分发包。让每个用户自己 `git clone` 再
 * `pnpm build:extension` 显然不成立，因此构建期就把包装好，跟站点一起发布。
 *
 * 产物（都在 `dist/extension/`，随 GitHub Pages 一起部署）：
 * - `ai-coach-extension.zip`：站点同源镜像，主链接挂掉时仍能用；
 * - `extension-package.json`：版本、体积、文件数、GitHub Releases 下载地址，
 *   页面据此显示「v0.2.0（9 KB）」并决定主链接指向哪里；
 * - `release-notes.md`：Releases 页的正文，CI 直接把这份文件交给 `gh release`；
 * - `index.html`：直接分享目录链接给人看时的落地页。
 *
 * 主下载路径是 GitHub Releases：`releases/download/ext-v<version>/ai-coach-extension.zip`。
 * 标签带版本号而不是用 `latest`，这样页面上的「v0.2.0」与它链到的包严格对应，
 * 不会出现站点写着 v0.2.0、点下去拿到 v0.3.0 的情况。
 */

const ROOT = new URL('..', import.meta.url).pathname
const SOURCE_DIR = join(ROOT, 'dist-extension')
const OUTPUT_DIR = join(ROOT, 'dist/extension')
const ZIP_NAME = 'ai-coach-extension.zip'
const INFO_NAME = 'extension-package.json'
const NOTES_NAME = 'release-notes.md'

const MANIFEST_PATH = join(ROOT, 'extension/manifest.json')

/** 递归收集文件，返回相对路径（`/` 分隔）与内容；按路径排序以保证产物稳定 */
async function collectFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  const files = []

  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const absolute = join(dir, entry.name)

    if (entry.isDirectory()) {
      files.push(...(await collectFiles(absolute)))
      continue
    }

    files.push({
      name: relative(SOURCE_DIR, absolute).split(sep).join('/'),
      data: await readFile(absolute),
    })
  }

  return files
}

/**
 * 包内说明。用户解压后第一眼看到的东西，因此写成「照做即可」的四步，
 * 而不是解释扩展做了什么——后者在站点上已经说过一遍。
 *
 * 文件名用 ASCII 的 `README.txt`：zip 的中文文件名要靠 UTF-8 标志位，
 * 而 Windows 资源管理器与部分解压工具对它的处理并不一致，正文中文不受影响。
 */
function readme(version) {
  return [
    'AI Coach - 提交记录导出扩展（安装说明）',
    `版本 ${version}`,
    '',
    '安装步骤（Chrome / Edge / 其它 Chromium 内核浏览器）：',
    '',
    '1. 把本压缩包解压到一个固定目录，例如「文档/AI-Coach-扩展」。',
    '   注意：扩展直接从这里加载，删掉这个目录扩展就失效了，所以不要解压到临时目录。',
    '2. 打开 chrome://extensions（Edge 为 edge://extensions），开启右上角「开发者模式」。',
    '3. 点「加载已解压的扩展程序」，选中解压出来的目录（能看到 manifest.json 的那一层）。',
    '4. 登录洛谷，打开任意 /record/ 页面，右下角会出现 AI Coach 面板。',
    '',
    '升级方式：',
    '这样安装的扩展不会自动更新。站点「账号绑定 › 洛谷」会显示线上版本号，',
    '比已装的版本新时重新下载、覆盖同名目录，然后到扩展管理页点一次「重新加载」。',
    '',
    '这个扩展只做一件事：在你自己已登录的页面里读取提交记录并导出为 JSON。',
    '它没有后台服务、没有 popup，也不向任何服务器上传数据。',
    '',
  ].join('\r\n')
}

/**
 * 仓库 slug（`owner/repo`），用于拼 GitHub Releases 的下载地址。
 *
 * CI 里有 `GITHUB_REPOSITORY`；本地跑脚本时退回到 `git remote get-url origin`。
 * 两者都拿不到就把地址留空——页面会退回同源镜像，而不是渲染一个猜出来的链接。
 */
function repoSlug() {
  const fromEnv = process.env.GITHUB_REPOSITORY

  if (typeof fromEnv === 'string' && /^[\w.-]+\/[\w.-]+$/.test(fromEnv)) {
    return fromEnv
  }

  try {
    const remote = execFileSync('git', ['remote', 'get-url', 'origin'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    const match = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(remote)

    return match === null ? null : `${match[1]}/${match[2]}`
  } catch {
    return null
  }
}

function landingPage(info) {
  const kb = (info.bytes / 1024).toFixed(1)

  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>AI Coach 浏览器扩展 · v${info.version}</title>
    <style>
      body { margin: 0 auto; max-width: 46rem; padding: 3rem 1.5rem 4rem;
        font-family: system-ui, -apple-system, "Segoe UI", "Noto Sans SC", sans-serif;
        line-height: 1.7; color: #1f2328; background: #fff; }
      h1 { font-size: 1.4rem; margin: 0 0 0.25rem; }
      .meta { color: #6a737d; font-size: 0.875rem; margin: 0 0 1.75rem; }
      ol { padding-left: 1.25rem; }
      li { margin: 0.5rem 0; }
      code { padding: 0.1rem 0.35rem; border-radius: 4px; background: #f3f4f6; font-size: 0.9em; }
      .download { display: inline-block; margin: 0.5rem 0 0.25rem; padding: 0.55rem 1.1rem;
        border-radius: 6px; background: #1f6feb; color: #fff; text-decoration: none; font-size: 0.95rem; }
      .download:hover { background: #1a5fd0; }
      .mirror { display: block; margin-bottom: 1.5rem; color: #6a737d; font-size: 0.8rem; }
      footer { margin-top: 2.5rem; padding-top: 1rem; border-top: 1px solid #e5e7eb;
        color: #6a737d; font-size: 0.8rem; }
      @media (prefers-color-scheme: dark) {
        body { color: #e6edf3; background: #0d1117; }
        code { background: #161b22; }
        footer { border-color: #30363d; }
      }
    </style>
  </head>
  <body>
    <h1>AI Coach 浏览器扩展</h1>
    <p class="meta">v${info.version} · ${kb} KB · 构建于 ${info.builtAt.slice(0, 10)}</p>

    <a class="download" href="${info.releaseUrl ?? `./${info.zip}`}" download>下载 ${info.zip}</a>
    ${info.releaseUrl === null ? '' : `<a class="mirror" href="./${info.zip}" download>备用：本站镜像下载</a>`}

    <ol>
      <li>解压到一个<strong>固定目录</strong>（删掉目录扩展即失效）。</li>
      <li>打开 <code>chrome://extensions</code>（Edge 为 <code>edge://extensions</code>），开启「开发者模式」。</li>
      <li>点「加载已解压的扩展程序」，选择解压出来的目录。</li>
      <li>登录洛谷并打开任意 <code>/record/</code> 页面，右下角出现 AI Coach 面板。</li>
    </ol>

    <p>扩展不会自动更新；覆盖目录后到扩展管理页点一次「重新加载」即可。</p>

    <footer>该扩展在你自己已登录的页面里读取提交记录，不上传任何数据。</footer>
  </body>
</html>
`
}

/**
 * Releases 页正文。CI 把这份文件原样交给 `gh release create --notes-file`，
 * 因此这里写的安装步骤就是用户在 Releases 页看到的安装步骤——两处文案不会漂。
 */
function releaseNotes(info) {
  const kb = (info.bytes / 1024).toFixed(1)

  return `适用于 Chrome / Edge 等 Chromium 内核浏览器（Manifest V3）。在你自己已登录的页面里读取提交记录并导出 JSON，没有后台服务，不上传数据。

## 安装

1. 下载下方 \`${info.zip}\`（${kb} KB），解压到一个固定目录（例如「文档 / AI-Coach-扩展」）。扩展直接从该目录加载，删掉即失效。
2. 打开 \`chrome://extensions\`（Edge 为 \`edge://extensions\`），开启右上角「开发者模式」。
3. 点「加载已解压的扩展程序」，选中解压出来的目录（里面有 manifest.json 的那一层）。
4. 登录洛谷，打开任意 \`/record/\` 页面，右下角出现 AI Coach 面板；抓取后导出 JSON，回到站点的「设置 › 数据」导入。

## 更新

未打包安装的扩展不会自动更新。站点「设置 › 账号与画像 › 洛谷」会显示线上版本号，比你装的版本新时重新下载、覆盖同名目录，再到扩展管理页点一次「重新加载」。

## 包内容

- \`manifest.json\`
- \`assets/content.js\`
- \`README.txt\`

sha256 \`${info.sha256}\`，构建于 ${info.builtAt}。
`
}

async function main() {
  const manifest = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'))
  const version = typeof manifest.version === 'string' ? manifest.version : '0.0.0'

  try {
    const info = await stat(SOURCE_DIR)

    if (!info.isDirectory()) {
      throw new Error('不是目录')
    }
  } catch {
    throw new Error(
      `缺少 ${relative(ROOT, SOURCE_DIR)}，先运行 \`pnpm build:extension\` 再打包。`,
    )
  }

  const files = await collectFiles(SOURCE_DIR)

  if (files.length === 0) {
    throw new Error(`${relative(ROOT, SOURCE_DIR)} 是空的，扩展没有构建成功。`)
  }

  if (!files.some((file) => file.name === 'manifest.json')) {
    throw new Error('产物里没有 manifest.json，浏览器会拒绝加载这个目录。')
  }

  const withReadme = [
    ...files,
    { name: 'README.txt', data: Buffer.from(`\uFEFF${readme(version)}`, 'utf8') },
  ].sort((a, b) => a.name.localeCompare(b.name))

  const zip = createZip(withReadme)
  const sha256 = createHash('sha256').update(zip).digest('hex')
  const slug = repoSlug()
  const releaseTag = `ext-v${version}`

  const info = {
    version,
    zip: ZIP_NAME,
    bytes: zip.length,
    files: withReadme.length,
    sha256,
    builtAt: new Date().toISOString(),
    releaseTag,
    // 标签带版本号，页面上写 v0.2.0 就一定是 v0.2.0 的包，而不是「当前最新」
    releaseUrl:
      slug === null
        ? null
        : `https://github.com/${slug}/releases/download/${releaseTag}/${ZIP_NAME}`,
  }

  // 先清空再写：上一次的产物若比这次多（例如删掉了某个资源），残留会一起发上去
  await rm(OUTPUT_DIR, { recursive: true, force: true })
  await mkdir(OUTPUT_DIR, { recursive: true })

  await writeFile(join(OUTPUT_DIR, ZIP_NAME), zip)
  await writeFile(join(OUTPUT_DIR, INFO_NAME), `${JSON.stringify(info, null, 2)}\n`, 'utf8')
  await writeFile(join(OUTPUT_DIR, NOTES_NAME), releaseNotes(info), 'utf8')
  await writeFile(join(OUTPUT_DIR, 'index.html'), landingPage(info), 'utf8')

  console.log(
    `扩展包：dist/extension/${ZIP_NAME}（v${version}，${(zip.length / 1024).toFixed(1)} KB，` +
      `${withReadme.length} 个文件，sha256 ${sha256.slice(0, 16)}…）`,
  )
  console.log(`发布目标：${info.releaseUrl ?? '未识别仓库（页面将退回同源镜像）'}`)
}

await main()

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
 * - `ai-coach-extension.zip`：稳定文件名，站点「账号绑定 › 洛谷」直接链它；
 * - `extension-package.json`：版本、体积、文件数，页面据此显示「v0.2.0（8 KB）」，
 *   并且解压安装的扩展不会自动更新，版本号对不上时用户可以自行判断要不要重下；
 * - `index.html`：直接分享目录链接给人看时的落地页。
 *
 * 顺带产出 `dist-extension` 的 sha256，写进控制台输出，便于人工核对线上包。
 */

const ROOT = new URL('..', import.meta.url).pathname
const SOURCE_DIR = join(ROOT, 'dist-extension')
const OUTPUT_DIR = join(ROOT, 'dist/extension')
const ZIP_NAME = 'ai-coach-extension.zip'
const INFO_NAME = 'extension-package.json'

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
      .download { display: inline-block; margin: 0.5rem 0 1.5rem; padding: 0.55rem 1.1rem;
        border-radius: 6px; background: #1f6feb; color: #fff; text-decoration: none; font-size: 0.95rem; }
      .download:hover { background: #1a5fd0; }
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

    <a class="download" href="./${info.zip}" download>下载 ${info.zip}</a>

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

  const info = {
    version,
    zip: ZIP_NAME,
    bytes: zip.length,
    files: withReadme.length,
    sha256,
    builtAt: new Date().toISOString(),
  }

  // 先清空再写：上一次的产物若比这次多（例如删掉了某个资源），残留会一起发上去
  await rm(OUTPUT_DIR, { recursive: true, force: true })
  await mkdir(OUTPUT_DIR, { recursive: true })

  await writeFile(join(OUTPUT_DIR, ZIP_NAME), zip)
  await writeFile(join(OUTPUT_DIR, INFO_NAME), `${JSON.stringify(info, null, 2)}\n`, 'utf8')
  await writeFile(join(OUTPUT_DIR, 'index.html'), landingPage(info), 'utf8')

  console.log(
    `扩展包：dist/extension/${ZIP_NAME}（v${version}，${(zip.length / 1024).toFixed(1)} KB，` +
      `${withReadme.length} 个文件，sha256 ${sha256.slice(0, 16)}…）`,
  )
}

await main()

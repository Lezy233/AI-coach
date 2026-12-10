import { resolve } from 'node:path'
import { defineConfig } from 'vite'

/**
 * 扩展的静态资源与站点分开：`extension/` 只放扩展真正要发布的东西（manifest）。
 *
 * 复用 `public/` 会把 favicon 之类塞进扩展包，也会让站点产物里多出一个
 * 与网页无关的 `manifest.json`。两个产物各自只带自己需要的文件，比事后
 * 在打包脚本里维护排除列表更可靠。
 */
export default defineConfig({
  publicDir: resolve(import.meta.dirname, 'extension'),
  build: {
    outDir: 'dist-extension',
    rollupOptions: {
      input: resolve(import.meta.dirname, 'src/extension/content.ts'),
      output: {
        entryFileNames: 'assets/[name].js',
      },
    },
  },
})

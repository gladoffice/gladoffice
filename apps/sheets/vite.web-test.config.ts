// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const other: Record<string, string> = {
  '@gladoffice/platform': '../platform/packages/platform/src/index.ts',
  '@gladoffice/ai-web': '../pdf/packages/ai-web/src/index.ts',
  '@gladoffice/xlsx-wasm': '../wasm/packages/xlsx-wasm/src/index.ts',
}
export default defineConfig({
  root,
  plugins: [
    {
      name: 'gladoffice-worktree-packages',
      enforce: 'pre',
      resolveId(id) {
        if (other[id]) {
          const local = resolve(root, 'packages', id.split('/')[1]!, 'src/index.ts')
          return existsSync(local) ? local : resolve(root, other[id])
        }
        if (!id.startsWith('@gladoffice/')) return
        const [, name, ...rest] = id.split('/')
        const dir = resolve(root, 'packages', name!)
        if (!existsSync(resolve(dir, 'package.json'))) return
        const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'))
        const key = rest.length ? './' + rest.join('/') : '.'
        let entry = pkg.exports?.[key]
        if (!entry && pkg.exports)
          for (const [pattern, target] of Object.entries(pkg.exports)) {
            if (!pattern.includes('*') || typeof target !== 'string') continue
            const [prefix, suffix] = pattern.split('*')
            if (key.startsWith(prefix!) && key.endsWith(suffix!))
              entry = target.replace(
                '*',
                key.slice(prefix!.length, suffix ? -suffix.length : undefined),
              )
          }
        if (entry && typeof entry === 'object') entry = entry.browser ?? entry.default
        if (typeof entry === 'string') return resolve(dir, entry)
      },
    },
    react(),
  ],
  server: { host: '127.0.0.1', port: 4187, fs: { allow: [resolve(root, '..')] } },
  build: {
    outDir: 'apps/sheets/.web-test-dist',
    emptyOutDir: true,
    rollupOptions: { input: 'apps/sheets/tests/web/harness.html' },
  },
})

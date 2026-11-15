// SPDX-License-Identifier: Apache-2.0
import { builtinModules, createRequire } from 'node:module'
import { relative } from 'node:path'
import type { Plugin } from 'vite'
import { repoRoot } from './build-env'

const require = createRequire(import.meta.url)
const browserBuffer = require.resolve('buffer/')
const CFB_NO_FS = '\0gladoffice-cfb-no-fs'
const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]))
const forbidden =
  /(?:^|[/\\])(?:ee|electron|electron-updater|electron-vite)(?:[/\\]|$)|\/src\/(?:main|preload)\//

export function webBoundary(): Plugin {
  let serving = false
  return {
    name: 'gladoffice-browser-boundary',
    enforce: 'pre',
    configResolved(config) {
      serving = config.command === 'serve'
    },
    resolveId(source, importer) {
      // The explicit npm buffer implementation is browser JavaScript, not the
      // Node built-in. Keep node:buffer forbidden to prevent accidental fallback.
      // The dev server instead pre-bundles the bare import (optimizeDeps below):
      // an absolute path skips that step and serves CommonJS without exports.
      if (source === 'buffer') return serving ? null : browserBuffer
      // cfb (the compound-file reader behind encrypted Word files) touches `fs` only
      // when given a file path; the browser passes bytes, so `fs` is an empty module.
      if (source === 'fs' && importer && /[\\/]node_modules[\\/]cfb[\\/]/.test(importer))
        return CFB_NO_FS
      if (
        builtins.has(source) ||
        source === 'electron' ||
        source.startsWith('electron/') ||
        source === 'electron-updater'
      ) {
        this.error(
          `Browser graph cannot import ${source}${importer ? ` from ${relative(repoRoot, importer)}` : ''}. Provide a real browser adapter.`,
        )
      }
      return null
    },
    load(id) {
      return id === CFB_NO_FS ? 'export default {}' : null
    },
    moduleParsed(info) {
      if (
        forbidden.test(info.id.replaceAll('\\', '/')) ||
        info.id.includes('__vite-browser-external')
      ) {
        this.error(`Forbidden desktop module in browser graph: ${info.id}`)
      }
    },
  }
}

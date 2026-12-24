// SPDX-License-Identifier: Apache-2.0
import { builtinModules, createRequire } from 'node:module'
import { relative } from 'node:path'
import type { Plugin } from 'vite'
import { repoRoot } from './build-env'

const require = createRequire(import.meta.url)
const browserBuffer = require.resolve('buffer/')
const NO_FILES = '\0gladoffice-no-files'
/**
 * The Node modules that only a function given a file's path uses; the page passes bytes, so
 * they are an empty module there. By the importing file:
 * - cfb, the compound-file reader behind encrypted Word files;
 * - upstream's PowerPoint engine, whose `savePptxToFile` stands in one file with the save the
 *   page uses.
 */
const FILE_ACCESS: [RegExp, string[]][] = [
  [/[\\/]node_modules[\\/]cfb[\\/]/, ['fs']],
  [/[\\/]packages[\\/]pptx-engine[\\/]src[\\/]index\.ts$/, ['node:fs', 'node:stream/promises']],
]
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
      if (
        importer &&
        FILE_ACCESS.some(([file, names]) => file.test(importer) && names.includes(source))
      )
        return NO_FILES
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
      return id === NO_FILES ? 'export default {}' : null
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

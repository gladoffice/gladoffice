// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'

/**
 * Worker bundles that must be one file (docs/spec/fly-through.md, 5): an exported deck or
 * website loads `js/stage-<kind>.js` alone, so every `import()` its kind makes is inlined
 * into it. Other workers keep their lazy chunks (Sheets' engine worker, for one). Vite builds
 * each worker on its own with fresh plugins, so the flag is per worker.
 */
export function selfContainedWorkers(entries: RegExp): Plugin {
  let single = false
  return {
    name: 'gladoffice-self-contained-workers',
    options(options) {
      const input = options.input
      const ids =
        typeof input === 'string'
          ? [input]
          : Array.isArray(input)
            ? input
            : Object.values(input ?? {})
      single = ids.some((id) => entries.test(id.replaceAll('\\', '/')))
      return null
    },
    outputOptions(output) {
      return single ? { ...output, inlineDynamicImports: true } : null
    },
  }
}

/** the stage runtimes' entries (packages/artboard/src/fly-through/site/<kind>.ts) */
export const STAGE_RUNTIMES =
  /packages\/artboard\/src\/stage\/site\/(?:strip|road|model|space|space-3d|canvas|fixed|layers)\.ts(?:\?|$)/

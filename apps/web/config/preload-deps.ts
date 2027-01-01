// SPDX-License-Identifier: Apache-2.0
import type { Plugin, ResolveModulePreloadDependenciesFn } from 'vite'

/** what of a built chunk the preload trim reads */
interface BuiltChunk {
  type: 'chunk' | 'asset'
  imports?: string[]
}

/** the files a chunk statically imports, its imports' imports and so on */
export function loadedWith(bundle: Record<string, BuiltChunk>, host: string): Set<string> {
  const loaded = new Set<string>()
  const visit = (file: string) => {
    for (const next of bundle[file]?.imports ?? [])
      if (!loaded.has(next)) {
        loaded.add(next)
        visit(next)
      }
  }
  visit(host)
  return loaded
}

/**
 * The preload list of a dynamic import without what its importer already loaded (docs/spec/
 * quality.md, Budgets). Vite lists every static dependency of the imported chunk, also those
 * the importing chunk itself imports, which are in memory by then: in a large editor chunk
 * each `import()` repeats them and their file names (Docs' chunk: 60 names). Preloading them
 * again does nothing, so the list leaves them out; the stylesheets stay as Vite lists them.
 */
export function trimPreloads(): {
  plugin: Plugin
  resolveDependencies: ResolveModulePreloadDependenciesFn
} {
  let bundle: Record<string, BuiltChunk> = {}
  const cache = new Map<string, Set<string>>()
  return {
    plugin: {
      name: 'gladoffice-trim-preloads',
      apply: 'build',
      // before Vite's import analysis writes the lists in its own generateBundle
      generateBundle: {
        order: 'pre',
        handler(_options, output) {
          bundle = output as unknown as Record<string, BuiltChunk>
          cache.clear()
        },
      },
      // the output's code is not kept while the static output is written (after-build.ts)
      closeBundle() {
        bundle = {}
      },
    },
    resolveDependencies(_file, deps, { hostId, hostType }) {
      if (hostType !== 'js' || !bundle[hostId]) return deps
      let loaded = cache.get(hostId)
      if (!loaded) cache.set(hostId, (loaded = loadedWith(bundle, hostId)))
      return deps.filter((dep) => !loaded.has(dep))
    },
  }
}

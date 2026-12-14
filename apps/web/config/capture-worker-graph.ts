// SPDX-License-Identifier: Apache-2.0
import { isAbsolute, relative } from 'node:path'
import type { Plugin } from 'vite'
import { repoRoot } from './build-env'

/** the modules of each worker chunk (`worker:<file>`), for the notices (static-output.ts) */
export const workerModuleGraph: Record<string, string[]> = {}

/** the chunks each worker chunk imports, statically or with `import()` (a fly-through runtime: none) */
export const workerImportGraph: Record<string, string[]> = {}

/** the chunks each worker chunk imports statically (the offline plan's AAC code, offline-plan.ts) */
export const workerStaticImports: Record<string, string[]> = {}

/** the chunks each worker chunk loads with `import()` */
export const workerDynamicImports: Record<string, string[]> = {}

/**
 * A worker script with every chunk it imports statically: what starting it downloads. A
 * worker with lazy chunks imports its own modules' chunk (worker-entry-alone.ts).
 */
export function workerScriptFiles(file: string): string[] {
  const files = [file]
  for (let index = 0; index < files.length; index++)
    for (const imported of workerStaticImports[`worker:${files[index]}`] ?? [])
      if (!files.includes(imported)) files.push(imported)
  return files
}

export function moduleProvenance(id: string): string {
  const source = id.split('\0').join('')
  if (isAbsolute(source)) return relative(repoRoot, source)
  return id.includes('\0') ? `virtual:${source}` : relative(repoRoot, source)
}

export function captureWorkerGraph(): Plugin {
  return {
    name: 'gladoffice-worker-provenance',
    generateBundle(_options, bundle) {
      for (const entry of Object.values(bundle)) {
        if (entry.type !== 'chunk') continue
        workerModuleGraph[`worker:${entry.fileName}`] = Object.keys(entry.modules).map(
          moduleProvenance,
        )
        workerImportGraph[`worker:${entry.fileName}`] = [...entry.imports, ...entry.dynamicImports]
        workerStaticImports[`worker:${entry.fileName}`] = [...entry.imports]
        workerDynamicImports[`worker:${entry.fileName}`] = [...entry.dynamicImports]
      }
    },
  }
}

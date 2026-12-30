// SPDX-License-Identifier: Apache-2.0
import { isAbsolute, relative, sep } from 'node:path'
import type { PluginContext } from 'rollup'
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

/** the modules a module imports, statically and with `import()`, as `moduleProvenance` names them */
export interface ModuleImports {
  still: string[]
  lazy: string[]
}

/** what each worker module imports */
export const workerModuleImports: Record<string, ModuleImports> = {}

/** those of a build, with the modules that only re-export, which are in no chunk */
export function allModuleImports(context: PluginContext): Record<string, ModuleImports> {
  return Object.fromEntries(
    [...context.getModuleIds()].map((id) => {
      const { importedIds = [], dynamicallyImportedIds = [] } = context.getModuleInfo(id) ?? {}
      return [
        moduleProvenance(id),
        {
          still: importedIds.map(moduleProvenance),
          lazy: dynamicallyImportedIds.map(moduleProvenance),
        },
      ]
    }),
  )
}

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

/** a module's path from the repository root, with `/` on Windows too (the build report's form) */
export function moduleProvenance(id: string): string {
  const source = id.split('\0').join('')
  const fromRoot = () => relative(repoRoot, source).split(sep).join('/')
  if (isAbsolute(source)) return fromRoot()
  return id.includes('\0') ? `virtual:${source}` : fromRoot()
}

export function captureWorkerGraph(): Plugin {
  return {
    name: 'gladoffice-worker-provenance',
    generateBundle(_options, bundle) {
      Object.assign(workerModuleImports, allModuleImports(this))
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

// SPDX-License-Identifier: Apache-2.0
import { basename } from 'node:path'
import type { GetManualChunk } from 'rollup'
import type { Plugin } from 'vite'

/** The modules an entry imports statically, the entry left out; none when nothing is lazy. */
function entryImports(meta: Parameters<GetManualChunk>[1]): { name: string; ids: Set<string> } {
  const infos = [...meta.getModuleIds()].map((id) => meta.getModuleInfo(id)!)
  const entry = infos.find((info) => info.isEntry)
  const ids = new Set<string>()
  if (!entry || !infos.some((info) => info.dynamicallyImportedIds.length)) return { name: '', ids }
  const next = [...entry.importedIds]
  for (let id = next.pop(); id !== undefined; id = next.pop()) {
    if (ids.has(id) || id === entry.id) continue
    ids.add(id)
    next.push(...(meta.getModuleInfo(id)?.importedIds ?? []))
  }
  // `<entry>-modules`: a `workersOnUse` rule (`<entry>-[^/]+\.js`) takes it with its worker
  return { name: `${basename(entry.id.split('?')[0]!).replace(/\.[^.]+$/, '')}-modules`, ids }
}

/**
 * A worker's entry chunk is never imported (docs/spec/architecture.md, A worker's entry chunk
 * is never imported): WebKit runs a module worker's own script again when a lazy chunk
 * imports it, which starts a second copy of the worker in the same thread. Rollup puts what
 * the entry and its lazy chunks share into the entry; this puts it into a chunk of its own.
 */
export function workerEntryAlone(): Plugin {
  return {
    name: 'gladoffice-worker-entry-alone',
    outputOptions(output) {
      // a self-contained worker is one file (self-contained-workers.ts)
      if (output.inlineDynamicImports) return null
      let own: { name: string; ids: Set<string> } | undefined
      const manualChunks: GetManualChunk = (id, meta) => {
        own ??= entryImports(meta)
        return own.ids.has(id) ? own.name : null
      }
      return { ...output, manualChunks }
    },
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter((file) => file.type === 'chunk')
      const entries = new Set(chunks.filter((chunk) => chunk.isEntry).map((c) => c.fileName))
      for (const chunk of chunks)
        for (const imported of [...chunk.imports, ...chunk.dynamicImports])
          if (entries.has(imported))
            this.error(
              `${chunk.fileName} imports the worker entry ${imported}; WebKit would run it twice`,
            )
    },
  }
}

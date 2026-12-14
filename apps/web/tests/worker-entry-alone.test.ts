// SPDX-License-Identifier: Apache-2.0
// A worker's entry chunk is never imported (docs/spec/architecture.md): WebKit runs it again.
import { describe, expect, it } from 'vitest'
import { rollup, type OutputChunk, type Plugin } from 'rollup'
import { workerEntryAlone } from '../config/worker-entry-alone'
import { selfContainedWorkers, FLY_THROUGH_RUNTIMES } from '../config/self-contained-workers'

const ENTRY = '/repo/apps/sheets/src/web/engine.worker.ts'

function files(sources: Record<string, string>): Plugin {
  return {
    name: 'files',
    resolveId: (id) => {
      const path = id.startsWith('./') ? `/repo/apps/sheets/src/web/${id.slice(2)}` : id
      return path in sources ? path : null
    },
    load: (id) => sources[id] ?? null,
  }
}

async function bundle(entry: string, sources: Record<string, string>, plugins: Plugin[]) {
  const build = await rollup({
    input: entry,
    plugins: [files({ [entry]: sources.entry!, ...sources }), ...plugins],
  })
  const { output } = await build.generate({ format: 'es' })
  await build.close()
  return output.filter((file): file is OutputChunk => file.type === 'chunk')
}

const engineWorker = {
  entry: `import { serve } from './host.ts'\nserve(() => import('./lazy.ts'))\n`,
  '/repo/apps/sheets/src/web/host.ts': `export const serve = (load) => self.addEventListener('message', load)\nexport const shared = (x) => x + 1\n`,
  '/repo/apps/sheets/src/web/lazy.ts': `import { shared } from './host.ts'\nexport default shared(1)\n`,
}

describe('worker entry alone', () => {
  it("a lazy chunk imports the worker's modules, never its entry", async () => {
    const chunks = await bundle(ENTRY, engineWorker, [workerEntryAlone()])
    const entry = chunks.find((chunk) => chunk.isEntry)!
    expect(entry.code).toContain('serve(')
    for (const chunk of chunks) expect(chunk.imports).not.toContain(entry.fileName)
    const lazy = chunks.find((chunk) => chunk.isDynamicEntry)!
    expect(lazy.imports).toHaveLength(1)
    expect(Object.keys(chunks.find((c) => c.fileName === lazy.imports[0])!.modules)).toEqual([
      '/repo/apps/sheets/src/web/host.ts',
    ])
  })

  it('without the plugin the lazy chunk imports the entry (the WebKit failure)', async () => {
    const chunks = await bundle(ENTRY, engineWorker, [])
    const entry = chunks.find((chunk) => chunk.isEntry)!
    expect(chunks.find((chunk) => chunk.isDynamicEntry)!.imports).toContain(entry.fileName)
  })

  it('a worker without lazy chunks stays one file', async () => {
    const chunks = await bundle(
      ENTRY,
      {
        entry: `import { serve } from './host.ts'\nserve(() => 1)\n`,
        '/repo/apps/sheets/src/web/host.ts': engineWorker['/repo/apps/sheets/src/web/host.ts'],
      },
      [workerEntryAlone()],
    )
    expect(chunks).toHaveLength(1)
  })

  it('a self-contained worker is left alone', async () => {
    const runtime = '/repo/packages/artboard/src/fly-through/site/strip.ts'
    const chunks = await bundle(runtime, engineWorker, [
      selfContainedWorkers(FLY_THROUGH_RUNTIMES),
      workerEntryAlone(),
    ])
    expect(chunks).toHaveLength(1)
  })
})

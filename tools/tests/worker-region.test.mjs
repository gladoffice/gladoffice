// SPDX-License-Identifier: Apache-2.0
// A worker cannot read the Region (no localStorage, no page) and would fall back to the browser's
// language in silence: the page hands it over with the job (docs/spec/shell.md, Region).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
/** the workers whose code reaches region(), and how each gets it */
const HANDED = {
  'apps/docs/src/renderer/docx-build.worker.ts': 'each save message carries it',
  'apps/pdf/src/engine/pdfium/pdfium.worker.ts': 'the decorate operation carries it',
  'apps/sheets/src/web/engine.worker.ts': 'openText takes the region with its options',
  'packages/pptx-artboard/src/pptxImport.worker.ts': 'draws no date: a field keeps its text',
  'packages/pptx-artboard/src/pptxSave.worker.ts': 'each save message carries it',
}

test('every worker that reaches the Region is handed it', async () => {
  const workers = execFileSync('git', ['ls-files', '--', 'apps', 'packages'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\n')
    .filter((file) => /\/src\/.*[/.-]worker\.ts$/.test(file))
  const empty = ['.svelte', '.css', '.wasm', '.woff2', '.webp', '.png', '.svg']
  const { metafile } = await build({
    entryPoints: workers,
    absWorkingDir: root,
    outdir: join(root, 'unwritten'),
    bundle: true,
    splitting: true,
    write: false,
    metafile: true,
    format: 'esm',
    logLevel: 'silent',
    external: ['node:*', '#node'],
    loader: Object.fromEntries(empty.map((type) => [type, 'empty'])),
    plugins: [
      {
        name: 'vite-queries',
        setup: (b) =>
          b.onResolve({ filter: /\?(?:url|raw|worker|inline)/ }, () => ({ external: true })),
      },
    ],
  })
  const reaches = (worker) => {
    const seen = new Set([worker])
    for (const file of seen)
      for (const { path } of metafile.inputs[file]?.imports ?? []) seen.add(path)
    return seen.has('packages/platform/src/region.ts')
  }
  assert.deepEqual(workers.filter(reaches), Object.keys(HANDED))
})

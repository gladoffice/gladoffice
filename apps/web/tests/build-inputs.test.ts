// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Generated build inputs: a build whose code loads a file that is
// not there (a git-ignored generated/ folder never built) fails instead of shipping a 404.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { build } from 'vite'
import { afterAll, expect, it } from 'vitest'
import { buildInputs } from '../config/build-inputs'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a small app whose worker fetches ../generated/engine.wasm, in a folder removed afterwards */
function app() {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-build-inputs-'))
  tempDirs.push(root)
  const put = (rel: string, body: string) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), body)
  }
  put(
    'src/main.js',
    "new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' })",
  )
  put('src/engine-worker.js', "fetch(new URL('../generated/engine.wasm', import.meta.url))")
  return { root, put }
}

const buildApp = (root: string) =>
  build({
    root,
    configFile: false,
    envFile: false,
    logLevel: 'silent',
    plugins: [buildInputs()],
    // the worker build shares the main build's logger, so the main plugin covers it
    worker: { format: 'es' },
    build: {
      outDir: join(root, 'dist'),
      write: false,
      lib: { entry: join(root, 'src/main.js'), formats: ['es'], fileName: 'main' },
    },
  })

it('a build whose code loads a generated file that is missing fails', async () => {
  const { root, put } = app()
  await expect(buildApp(root)).rejects.toThrow(
    /\.\.\/generated\/engine\.wasm.*missing at build time.*bun run build:wasm/s,
  )
  put('generated/engine.wasm', 'wasm')
  await expect(buildApp(root)).resolves.toBeDefined()
})

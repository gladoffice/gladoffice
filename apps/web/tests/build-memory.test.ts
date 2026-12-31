// SPDX-License-Identifier: Apache-2.0
// What keeps the web build's memory down (docs/spec/architecture.md, Build memory).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { rollup, type OutputChunk } from 'rollup'
import { build, type Plugin } from 'vite'
import { afterEach, expect, it } from 'vitest'
import { phosphorWeights } from '../config/phosphor-weights'
import { workerBuildsInTurn } from '../config/worker-builds-in-turn'
import { loadPhosphor } from '../../../packages/artboard/src/icons/library'

const root = resolve(__dirname, '../../..')
const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

it.each(['regular', 'duotone'] as const)(
  'a build has the %s Phosphor weight as one module with the icons of the glob',
  async (weight) => {
    const bundle = await rollup({
      input: join(root, `packages/artboard/src/icons/phosphor/${weight}.ts`),
      plugins: [phosphorWeights()],
    })
    const { output } = await bundle.generate({ format: 'es' })
    const { code, modules } = output[0] as OutputChunk
    expect(output).toHaveLength(1)
    expect(Object.keys(modules).filter((id) => id.includes('@phosphor-icons/core/'))).toHaveLength(
      1,
    )
    const url = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
    const icons = Object.values(((await import(/* @vite-ignore */ url)) as Built).default)
    expect(icons).toEqual([...(await loadPhosphor(weight)).values()])
  },
  60_000,
)
type Built = { default: Record<string, string> }

it('at most three worker builds run at once, and a worker inside a worker does not wait', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-workers-'))
  folders.push(dir)
  const names = [0, 1, 2, 3, 4, 5]
  const start = (name: string) =>
    `new Worker(new URL('./${name}.js', import.meta.url), { type: 'module' })\n`
  writeFileSync(join(dir, 'main.js'), names.map((n) => `import './page${n}.js'\n`).join(''))
  for (const n of names) {
    writeFileSync(join(dir, `page${n}.js`), start(`outer${n}`))
    writeFileSync(join(dir, `outer${n}.js`), start(`inner${n}`))
    writeFileSync(join(dir, `inner${n}.js`), `postMessage(${n})\n`)
  }
  let open = 0
  let most = 0
  const count = (): Plugin => {
    let outer = false
    return {
      name: 'count',
      load(id) {
        if (/outer\d\.js$/.test(id)) {
          outer = true
          most = Math.max(most, ++open)
        }
        return null
      },
      closeBundle: () => void (outer && open--),
    }
  }
  const result = await build({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    build: { write: false, rollupOptions: { input: join(dir, 'main.js') } },
    worker: { format: 'es', plugins: () => [workerBuildsInTurn(), count()] },
  })
  const files = (Array.isArray(result) ? result : [result]).flatMap((r) =>
    'output' in r ? r.output.map((file) => file.fileName) : [],
  )
  for (const n of names) {
    expect(files.some((file) => file.includes(`outer${n}-`))).toBe(true)
    expect(files.some((file) => file.includes(`inner${n}-`))).toBe(true)
  }
  expect(most).toBe(3)
}, 60_000)

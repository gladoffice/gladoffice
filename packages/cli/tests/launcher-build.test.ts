// SPDX-License-Identifier: Apache-2.0
// bin/gladoffice in a checkout: when it builds dist/, and under which lock. A small checkout with
// a build.mjs that only counts its runs stands in for the real build.
import { spawn, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { tempDir } from './helpers'

const windows = process.platform === 'win32'
const path = (process.env.PATH ?? '').split(delimiter)
const find = (name: string) => path.map((dir) => join(dir, name)).find((file) => existsSync(file))

const BUILD = `import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const at = (name) => fileURLToPath(new URL(name, import.meta.url))
appendFileSync(at('runs'), 'x')
await new Promise((done) => setTimeout(done, 300))
mkdirSync(at('dist'), { recursive: true })
writeFileSync(at('dist/gladoffice.mjs'), 'export const main = () => console.log("ran")')
writeFileSync(at('dist/build-meta.json'), '{}')
`

function checkout(sharedTmp: boolean) {
  const parent = tempDir()
  const cli = join(parent, 'repo', 'packages', 'cli')
  mkdirSync(join(cli, 'bin'), { recursive: true })
  mkdirSync(join(cli, 'src'))
  if (sharedTmp) mkdirSync(join(parent, 'tmp'))
  copyFileSync(new URL('../bin/gladoffice', import.meta.url), join(cli, 'bin', 'gladoffice'))
  writeFileSync(join(cli, 'package.json'), '{"type":"module"}')
  writeFileSync(join(cli, 'build.mjs'), BUILD)
  writeFileSync(join(cli, 'src', 'cli.ts'), '')
  expect(spawnSync('git', ['init', '-q'], { cwd: join(parent, 'repo') }).status).toBe(0)
  const launch = (env: NodeJS.ProcessEnv = process.env) =>
    new Promise<{ code: number | null; stdout: string }>((done) => {
      const child = spawn(process.execPath, [join(cli, 'bin', 'gladoffice')], { env })
      let stdout = ''
      child.stdout.on('data', (part) => (stdout += part))
      child.on('close', (code) => done({ code, stdout: stdout.trim() }))
    })
  return {
    cli,
    launch,
    lock: join(parent, 'tmp', 'cli-build.lock'),
    builds: () => readFileSync(join(cli, 'runs'), 'utf8').length,
  }
}
const ran = { code: 0, stdout: 'ran' }

describe('the launcher in a checkout', () => {
  it.skipIf(!find('flock'))(
    'two launches at once build once, under a lock flock makes in the shared tmp folder',
    async () => {
      const c = checkout(true)
      expect(await Promise.all([c.launch(), c.launch()])).toEqual([ran, ran])
      expect(c.builds()).toBe(1)
      expect(existsSync(c.lock)).toBe(true)
    },
  )

  it('without a flock program, and without a shared tmp folder, it builds directly', async () => {
    const bin = tempDir()
    if (!windows) symlinkSync(find('git')!, join(bin, 'git'))
    const env = windows ? process.env : { ...process.env, PATH: bin }
    for (const sharedTmp of [true, false]) {
      const c = checkout(sharedTmp)
      expect(await c.launch(env)).toEqual(ran)
      expect(c.builds()).toBe(1)
    }
  })

  it('a build killed before its last file is built again; a whole one is not', async () => {
    const c = checkout(false)
    await c.launch()
    await c.launch()
    expect(c.builds()).toBe(1)
    rmSync(join(c.cli, 'dist', 'build-meta.json'))
    expect(await c.launch()).toEqual(ran)
    expect(c.builds()).toBe(2)
    const later = new Date(Date.now() + 10_000)
    utimesSync(join(c.cli, 'src', 'cli.ts'), later, later)
    await c.launch()
    expect(c.builds()).toBe(3)
  })
})

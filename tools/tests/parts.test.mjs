// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chain, closure, describePart, guideIsCurrent, readRepository, table } from '../parts.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const made = []
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

/** A small repository: app > ui > big > small, app's tests use `extra`. */
function repository() {
  const dir = mkdtempSync(join(tmpdir(), 'parts-'))
  made.push(dir)
  const put = (file, text) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), typeof text === 'string' ? text : JSON.stringify(text))
  }
  const pack = (folder, name, more = {}) =>
    put(`${folder}/package.json`, { name: `@x/${name}`, exports: './src/index.ts', ...more })
  put('package.json', { workspaces: ['apps/*', 'packages/*'] })
  pack('apps/app', 'app', { dependencies: { '@x/ui': '*' }, devDependencies: { '@x/extra': '*' } })
  put('apps/app/src/index.ts', "import '@x/ui'\nimport '../../../tools/shared.mjs'\n")
  put('apps/app/tests/a.test.ts', "import '../../../fixtures/a.json'\n")
  pack('packages/ui', 'ui')
  put('packages/ui/src/index.ts', "\n\nimport { big } from '@x/big'\nexport { big }\n")
  pack('packages/big', 'big', { dependencies: { '@x/small': '*' } })
  put('packages/big/src/index.ts', 'export const big = 1\n')
  pack('packages/small', 'small')
  put('packages/small/src/index.ts', 'export {}\n')
  pack('packages/extra', 'extra')
  put('packages/extra/src/index.ts', 'export {}\n')
  put('tools/shared.mjs', '')
  put('fixtures/a.json', '{}')
  for (const args of [
    ['init', '-q'],
    ['add', '.'],
  ])
    spawnSync('git', args, { cwd: dir })
  return readRepository(dir)
}

test('a part needs what its source imports and its dependencies name, all the way down', () => {
  const part = describePart(repository(), 'app')
  assert.deepEqual(
    part.packages.map((p) => p.dir),
    ['apps/app', 'packages/big', 'packages/small', 'packages/ui'],
  )
  assert.deepEqual(part.onlyForTests, ['packages/extra'])
})

test('a big package says how many it brings and which import needs it', () => {
  const big = describePart(repository(), 'apps/app').packages.find((p) => p.name === '@x/big')
  assert.equal(big.brings, 1)
  assert.deepEqual(big.through, ['apps/app', 'packages/ui', 'packages/big'])
  assert.equal(big.because, 'packages/ui/src/index.ts:3 (@x/big)')
})

test('a part names the folders outside the packages and who needs it', () => {
  const repo = repository()
  const part = describePart(repo, 'app')
  assert.deepEqual(part.outside, ['tools/shared.mjs'])
  assert.deepEqual(part.outsideForTestsAndScripts, ['fixtures/'])
  assert.deepEqual(describePart(repo, '@x/big').neededBy, ['packages/ui'])
  assert.throws(() => describePart(repo, 'nothing'), /no app or package "nothing"/)
})

test('the graph walks end in a cycle', () => {
  const graph = new Map([
    ['a', ['b']],
    ['b', ['a', 'c']],
  ])
  assert.deepEqual([...closure(graph, 'a')], ['a', 'b', 'c'])
  assert.deepEqual([...closure(graph, 'a', 'b')], ['a'])
  assert.deepEqual(chain(graph, 'a', 'c'), ['a', 'b', 'c'])
})

test('the parts table in docs/FORKING.md is current (bun run gen:parts)', () => {
  assert.ok(guideIsCurrent(root, table(readRepository(root))))
})

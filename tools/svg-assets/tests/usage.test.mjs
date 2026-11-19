// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 14. Where an asset is used.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, after } from 'node:test'
import { run } from '../usage.mjs'

const tempDirs = []
after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const FOX = 'animals-fox-rounded-cartoon'

/** a template folder: one with the fox twice (once in a group), one with another asset, one with none */
function templates() {
  const dir = tempDir('gladoffice-svg-usage-')
  const group = (id, assetId, children = []) => ({ type: 'group', id, assetId, children })
  const write = (id, name, elements) =>
    writeFileSync(join(dir, `${id}.json`), JSON.stringify({ id, name, pages: [{ elements }] }))
  write('video-forest-walk', 'Forest walk', [
    group('a', FOX),
    { type: 'group', id: 'b', children: [group('c', FOX)] },
  ])
  write('video-fox-facts', 'Fox facts', [group('d', 'animals-cat-tabby-rounded-cartoon')])
  // the id in its text only (a name), never as an element's assetId
  write('poster-fox', `${FOX} poster`, [{ type: 'text', id: 'e' }])
  return dir
}

test('usage lists the templates whose elements carry the id, with title and count', () => {
  const { code, text } = run([FOX, '--templates', templates()])
  assert.equal(code, 0)
  assert.deepEqual(text.split('\n'), [
    'video-forest-walk\tForest walk\t2',
    `1 template(s) use ${FOX}`,
  ])
})

test('usage --json prints the same as JSON', () => {
  const { text } = run(['--json', '--templates', templates(), FOX])
  assert.deepEqual(JSON.parse(text), {
    id: FOX,
    templates: [{ id: 'video-forest-walk', title: 'Forest walk', elements: 2 }],
    generators: [],
  })
  assert.equal(run([]).code, 2)
})

test('usage --gen lists the generators that call asset with the id', () => {
  const gen = tempDir('gladoffice-svg-gen-')
  mkdirSync(join(gen, 'video-forest-walk-g1', 'old'), { recursive: true })
  mkdirSync(join(gen, 'node_modules'))
  writeFileSync(join(gen, 'video-forest-walk-g1', 'gen.mjs'), `asset('${FOX}', 'f', 10, 0, 0)`)
  writeFileSync(join(gen, 'video-forest-walk-g1', 'old', 'gen-v2.mjs'), `asset("${FOX}", 'f')`)
  // a longer id that starts with it, a helper that is not a generator, a dependency
  writeFileSync(join(gen, 'video-forest-walk-g1', 'gen-v3.mjs'), `asset('${FOX}-2', 'f')`)
  writeFileSync(join(gen, 'video-forest-walk-g1', 'lib.mjs'), `asset('${FOX}', 'f')`)
  writeFileSync(join(gen, 'node_modules', 'gen.mjs'), `asset('${FOX}', 'f')`)
  const { text } = run([FOX, '--json', '--templates', templates(), '--gen', gen])
  assert.deepEqual(JSON.parse(text).generators, [
    join(gen, 'video-forest-walk-g1', 'gen.mjs'),
    join(gen, 'video-forest-walk-g1', 'old', 'gen-v2.mjs'),
  ])
  const plain = run([FOX, '--templates', templates(), '--gen', gen]).text.split('\n')
  assert.equal(plain.at(-1), `2 generator(s) call asset('${FOX}')`)
})

test("usage counts a composed map's assetIds", () => {
  const dir = tempDir('gladoffice-svg-usage-map-')
  const map = { type: 'group', id: 'm', assetIds: ['tiles-pf-grass-top-pixel', FOX], children: [] }
  writeFileSync(
    join(dir, 'poster-level.json'),
    JSON.stringify({ id: 'poster-level', name: 'Level', pages: [{ elements: [map] }] }),
  )
  assert.equal(run([FOX, '--templates', dir]).text.split('\n')[0], 'poster-level\tLevel\t1')
})

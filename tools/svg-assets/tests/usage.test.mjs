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

/** an asset file: the fox drawn with `d`, its metadata naming it `name` */
const foxSvg = (d, name = 'Fox') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000"><metadata><gladoffice:asset xmlns:gladoffice="https://gladoffice.com/ns/svg-asset/1">{"id":"${FOX}","name":"${name}"}</gladoffice:asset></metadata><path d="${d}" fill="#c06030"/></svg>`

/** a library folder (or a pack's extracted copy under `<root>/<pack>`) holding the fox as `svg` */
function library(dir, svg) {
  mkdirSync(join(dir, 'bundles'), { recursive: true })
  writeFileSync(
    join(dir, 'bundles', 'animals--rounded-cartoon.json'),
    JSON.stringify({ version: 1, assets: { [FOX]: svg } }),
  )
  return dir
}

/** templates whose fox groups recorded the packs `packs` (one template per pack) */
function packedTemplates(packs) {
  const dir = tempDir('gladoffice-svg-stale-t-')
  for (const [i, pack] of packs.entries())
    writeFileSync(
      join(dir, `video-fox-${i}.json`),
      JSON.stringify({
        id: `video-fox-${i}`,
        name: `Fox ${i}`,
        pages: [
          { elements: [{ type: 'group', id: 'a', assetId: FOX, assetPack: pack, children: [] }] },
        ],
      }),
    )
  // no pack recorded: not judged
  writeFileSync(
    join(dir, 'video-fox-x.json'),
    JSON.stringify({
      id: 'video-fox-x',
      name: 'X',
      pages: [{ elements: [{ type: 'group', id: 'b', assetId: FOX }] }],
    }),
  )
  return dir
}

test('usage --stale lists the elements whose recorded pack draws the asset otherwise than the library', () => {
  const packs = tempDir('gladoffice-svg-stale-p-')
  library(join(packs, 'svg-library-old-01', 'apps/svg/library'), foxSvg('M0 0L10 10Z'))
  library(join(packs, 'svg-library-new-01', 'apps/svg/library'), foxSvg('M0 0L20 20Z'))
  const lib = library(tempDir('gladoffice-svg-stale-l-'), foxSvg('M0 0L20 20Z'))
  const args = [
    '--stale',
    '--templates',
    packedTemplates(['svg-library-old-01', 'svg-library-new-01']),
  ]
  const { code, text } = run([...args, '--packs', packs, '--library', lib])
  assert.equal(code, 0)
  assert.deepEqual(text.split('\n'), [
    `video-fox-0\t${FOX}\tsvg-library-old-01\t1\tredrawn`,
    '1 stale element group(s) in 1 template(s)',
  ])
  assert.deepEqual(JSON.parse(run([...args, '--packs', packs, '--library', lib, '--json']).text), [
    {
      template: 'video-fox-0',
      id: FOX,
      pack: 'svg-library-old-01',
      elements: 1,
      status: 'redrawn',
    },
  ])
})

test('usage --stale ignores a change of metadata and names a pack it cannot read', () => {
  const packs = tempDir('gladoffice-svg-stale-p-')
  library(join(packs, 'svg-library-old-01', 'apps/svg/library'), foxSvg('M0 0L10 10Z', 'Old fox'))
  const lib = library(tempDir('gladoffice-svg-stale-l-'), foxSvg('M0 0L10 10Z', 'Red fox'))
  const dir = packedTemplates(['svg-library-old-01', 'svg-library-gone-01'])
  const { text } = run(['--stale', '--templates', dir, '--packs', packs, '--library', lib])
  assert.deepEqual(text.split('\n'), [
    `video-fox-1\t${FOX}\tsvg-library-gone-01\t1\tpack not extracted`,
    '1 stale element group(s) in 1 template(s)',
  ])
})

// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 14. The Alpha pack rebuild.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { upgradeAsset, upgradeLibrary } from '../upgrade-metadata.mjs'

const tempDirs = []
after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

const META = /(<gladoffice:asset[^>]*>)(.*?)(<\/gladoffice:asset>)/s
const svg = (json) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">\n<metadata><gladoffice:asset xmlns:gladoffice="https://gladoffice.com/ns/svg-asset/1">${json}</gladoffice:asset></metadata>\n<path d="M0 0h10v10z"/>\n</svg>\n`

const LEGACY = '{"format":1,"id":"tiles-td-a-pixel","name":"A","view":"top-down","rig":"none"}'
const CURRENT =
  '{"format":"glad-svg-asset","schema":1,"id":"tiles-td-a-pixel","name":"A","view":"top","rig":"none"}'

test('upgradeAsset moves format 1 to glad-svg-asset and schema 1 and top-down to top, nothing else', () => {
  assert.equal(upgradeAsset(svg(LEGACY)), svg(CURRENT))
  const side = '{"format":1,"id":"p","name":"P","view":"side","rig":"humanoid-v1"}'
  assert.equal(
    upgradeAsset(svg(side)),
    svg(
      '{"format":"glad-svg-asset","schema":1,"id":"p","name":"P","view":"side","rig":"humanoid-v1"}',
    ),
  )
})

test('upgradeAsset handles metadata stored with &quot; and format anywhere in it', () => {
  const meta = { id: 'v', name: 'R&D "x" <y>', size: { format: 1 }, format: 1, view: 'top-down' }
  const escaped = JSON.stringify(meta).replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  const out = upgradeAsset(svg(escaped.replaceAll('<', '&lt;').replaceAll('>', '&gt;')))
  const after = JSON.parse(
    META.exec(out)[2]
      .replaceAll('&quot;', '"')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&'),
  )
  assert.deepEqual(after, { ...meta, format: 'glad-svg-asset', schema: 1, view: 'top' })
  assert.ok(out.includes('&quot;format&quot;:&quot;glad-svg-asset&quot;,&quot;schema&quot;:1'))
  assert.ok(out.includes('&quot;size&quot;:{&quot;format&quot;:1}'), 'a nested format is kept')
})

test('upgradeAsset leaves current assets alone and refuses metadata it cannot read', () => {
  const current = svg(CURRENT)
  assert.equal(upgradeAsset(current), current)
  assert.throws(() => upgradeAsset('<svg/>'), /no metadata/)
  assert.throws(() => upgradeAsset(svg('{"format":1,')), /metadata/)
  assert.throws(() => upgradeAsset(svg('{"format":2,"id":"x"}')), /format/)
})

/** a library folder with one bundle of `assets` and an index written as `index` */
function library(assets, index) {
  const dir = mkdtempSync(join(tmpdir(), 'svg-upgrade-'))
  tempDirs.push(dir)
  mkdirSync(join(dir, 'bundles'))
  writeFileSync(
    join(dir, 'bundles', 'tiles--pixel.json'),
    `${JSON.stringify({ version: 1, assets }, null, 2)}\n`,
  )
  writeFileSync(join(dir, 'index.json'), `${JSON.stringify(index, null, 2)}\n`)
  return dir
}
const read = (dir, name) => readFileSync(join(dir, name), 'utf8')
const OLD_INDEX = {
  version: 1,
  license: 'CC0-1.0',
  assets: [{ id: 'tiles-td-a-pixel', view: 'top-down', batch: 'P1' }],
}

test('upgradeLibrary rewrites bundles and a version 1 index, and a second run changes nothing', () => {
  const dir = library(
    { 'tiles-td-a-pixel': svg(LEGACY), 'tiles-td-b-pixel': svg(CURRENT) },
    OLD_INDEX,
  )
  const first = upgradeLibrary(dir)
  assert.deepEqual(first, { bundles: ['tiles--pixel.json'], assets: 1, index: true })
  assert.deepEqual(JSON.parse(read(dir, 'bundles/tiles--pixel.json')), {
    version: 1,
    assets: { 'tiles-td-a-pixel': svg(CURRENT), 'tiles-td-b-pixel': svg(CURRENT) },
  })
  assert.deepEqual(JSON.parse(read(dir, 'index.json')), {
    format: 'glad-svg-library',
    schema: 1,
    license: 'CC0-1.0',
    assets: [{ id: 'tiles-td-a-pixel', view: 'top', batch: 'P1' }],
  })
  const bytes = [read(dir, 'bundles/tiles--pixel.json'), read(dir, 'index.json')]
  assert.deepEqual(upgradeLibrary(dir), { bundles: [], assets: 0, index: false })
  assert.deepEqual([read(dir, 'bundles/tiles--pixel.json'), read(dir, 'index.json')], bytes)
})

test('upgradeLibrary --dry-run writes nothing', () => {
  const dir = library({ 'tiles-td-a-pixel': svg(LEGACY) }, OLD_INDEX)
  const bytes = [read(dir, 'bundles/tiles--pixel.json'), read(dir, 'index.json')]
  assert.deepEqual(upgradeLibrary(dir, { dryRun: true }), {
    bundles: ['tiles--pixel.json'],
    assets: 1,
    index: true,
  })
  assert.deepEqual([read(dir, 'bundles/tiles--pixel.json'), read(dir, 'index.json')], bytes)
})

test('upgradeLibrary stops at a bundle that is not laid out as the import writes it', () => {
  const dir = library({ 'tiles-td-a-pixel': svg(LEGACY) }, OLD_INDEX)
  writeFileSync(
    join(dir, 'bundles', 'tiles--pixel.json'),
    JSON.stringify({ version: 1, assets: { 'tiles-td-a-pixel': svg(LEGACY) } }),
  )
  assert.throws(() => upgradeLibrary(dir), /laid out/)
})

// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 15. Pixel assets: the checker and the import.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { addTileSeams } from '../check.mjs'
import { MAX_LIBRARY_FILES, importAssets } from '../import.mjs'
import { checkAsset } from '../lib/rules.mjs'
import { compilePx, loadPalettes } from '../pixel/px.mjs'

const palettes = loadPalettes()
const GOLDEN = new URL('../pixel/golden/', import.meta.url)
const golden = (name) => readFileSync(new URL(name, GOLDEN), 'utf8')
const dirs = []
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'pixel-import-'))
  dirs.push(d)
  return d
}
const rules = (r) => r.errors.map((e) => e.rule)

/** A 4×4 tile `.px` of a set, from four rows of letters (G grass, S soil, . none). */
const tilePx = (id, tile, rows) =>
  `id: ${id}\nname: Test tile\ntags: a, b, c\ncategory: tiles\nview: side\ngrid: 4x4\n` +
  `palette: meadow-24\ntile: ${tile}\nauthor: test\nlegend:\n  . = none\n  G = grass\n  S = soil\n` +
  `pixels\n${rows.join('\n')}\n`
const build = (text) => compilePx(text, palettes).svg
const check = (text, id) => checkAsset(text, `${id}.svg`)

test('a pixel asset built by the converter passes the checker', () => {
  for (const name of [
    'people-pf-botanist-pixel',
    'tiles-pf-stone-top-pixel',
    'buildings-td-shop-bakery-pixel',
  ]) {
    const r = check(golden(`${name}.svg`), name)
    assert.deepEqual(r.errors, [], name)
    assert.equal(r.meta.style, 'pixel')
  }
})

test("a pixel SVG that is not the converter's build fails pixel-source", () => {
  const name = 'tiles-pf-stone-top-pixel'
  const svg = golden(`${name}.svg`)
  // the same pixels drawn as two rectangles instead of one
  const split = svg.replace(/M0 0h16v1h-16z/, 'M0 0h8v1h-8zM8 0h8v1h-8z')
  assert.notEqual(split, svg)
  assert.ok(rules(check(split, name)).includes('pixel-source'))
  assert.ok(rules(check(svg.replace('<path ', '<circle r="1" '), name)).includes('pixel-source'))
  assert.ok(rules(check(svg.replace(/d="M/, 'd="M0.5 0h1v1h-1zM'), name)).includes('pixel-source'))
  assert.ok(
    rules(check(svg.replace(' shape-rendering="crispEdges"', ''), name)).includes('pixel-source'),
  )
})

test('a pixel colour outside its palette fails', () => {
  const name = 'tiles-pf-stone-top-pixel'
  const svg = golden(`${name}.svg`)
  const fill = /fill="(#[0-9A-F]{6})"/.exec(svg)[1]
  assert.ok(
    rules(check(svg.replace(`fill="${fill}"`, 'fill="#123456"'), name)).includes('pixel-palette'),
  )
  assert.ok(
    rules(
      check(svg.replace(/data-gladoffice-swatch="[^"]+"/, 'data-gladoffice-swatch="lava"'), name),
    ).includes('pixel-palette'),
  )
})

test('tile pieces of a set whose facing edges differ fail tile-seam', () => {
  const left = tilePx('tiles-t-left-pixel', 'slice3 set t piece left', [
    'GGGG',
    'SSSS',
    'SSSS',
    'SSSS',
  ])
  const good = tilePx('tiles-t-middle-pixel', 'slice3 set t piece middle', [
    'GGGG',
    'SSSS',
    'SSSS',
    'SSSS',
  ])
  const bad = tilePx('tiles-t-middle-pixel', 'slice3 set t piece middle', [
    'GGGG',
    'GGGG',
    'SSSS',
    'SSSS',
  ])
  const run = (...pxs) => addTileSeams(pxs.map((px) => check(build(px), /id: (\S+)/.exec(px)[1])))
  assert.deepEqual(
    run(left, good).flatMap((r) => r.errors),
    [],
  )
  const results = run(left, bad)
  assert.deepEqual(
    results.map((r) => rules(r)),
    [['tile-seam'], []],
  )
  assert.match(results[0].errors[0].message, /left's right edge and middle's left edge/)
})

test('a lone fill tile whose opposite edges differ warns', () => {
  const fill = tilePx('tiles-f-pixel', 'fill', ['GSSG', 'SSSS', 'SSSS', 'GSSG'])
  const [ok] = addTileSeams([check(build(fill), 'tiles-f-pixel')])
  assert.deepEqual(ok.warnings, [])
  const off = tilePx('tiles-f-pixel', 'fill', ['GSSS', 'SSSS', 'SSSS', 'SSSS'])
  const [r] = addTileSeams([check(build(off), 'tiles-f-pixel')])
  assert.deepEqual(r.errors, [])
  assert.deepEqual(
    r.warnings.map((w) => w.rule),
    ['tile-seam', 'tile-seam'],
  )
})

test('two touching materials that fall to one moss shade warn', () => {
  // roof (red) and wood (brown) are both a middle shade in moss-4
  const rows = Array.from({ length: 16 }, () => 'RRRRRRRRWWWWWWWW')
  const px =
    'id: objects-wall-pixel\nname: Wall\ntags: a, b, c\ncategory: objects\nview: icon\ngrid: 16x16\n' +
    `palette: hearth-16\nauthor: test\nlegend:\n  . = none\n  R = roof\n  W = wood\npixels\n${rows.join('\n')}\n`
  const r = check(build(px), 'objects-wall-pixel')
  assert.deepEqual(r.errors, [])
  assert.deepEqual(
    r.warnings.map((w) => w.rule),
    ['pixel-moss'],
  )
})

test('pixel bundles and the tiles category raise the library to 100 files', () => {
  assert.equal(MAX_LIBRARY_FILES, 100)
})

test('import requires the .px beside a pixel SVG, refuses a mismatch and copies the .px to the sources', async () => {
  const name = 'tiles-pf-stone-top-pixel'
  const from = tempDir()
  const out = tempDir()
  const sources = tempDir()
  const quiet = () => {}
  const source = golden(`${name}.px`).replace(/^author: .*$/m, 'author: Test')
  writeFileSync(join(from, `${name}.svg`), build(source))
  const missing = await importAssets({
    approved: [name],
    from: [from],
    out,
    sources,
    batch: 'PG1',
    log: quiet,
  })
  assert.match(missing.refused[0].reasons[0], /not beside/)
  writeFileSync(join(from, `${name}.px`), source.replace(/^name: .*$/m, 'name: Other'))
  const mismatch = await importAssets({
    approved: [name],
    from: [from],
    out,
    sources,
    batch: 'PG1',
    log: quiet,
  })
  assert.match(mismatch.refused[0].reasons[0], /not the build/)
  writeFileSync(join(from, `${name}.px`), source)
  const ok = await importAssets({
    approved: [name],
    from: [from],
    out,
    sources,
    batch: 'PG1',
    log: quiet,
  })
  assert.deepEqual(ok.added, [name])
  assert.equal(readFileSync(join(sources, `${name}.px`), 'utf8'), source)
  assert.ok(existsSync(join(out, 'bundles', 'tiles--pixel.json')))
  const index = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'))
  assert.deepEqual(
    [index.assets[0].style, index.assets[0].width, index.assets[0].height],
    ['pixel', 16, 16],
  )
})

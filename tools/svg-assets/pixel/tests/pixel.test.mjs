// SPDX-License-Identifier: Apache-2.0
// node --test tools/svg-assets/pixel/tests/pixel.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkAgainstRow, validate } from '../validate.mjs'
import { sheetData, sheetHtml } from '../preview.mjs'
import {
  collectPx,
  compilePx,
  loadPalettes,
  mergeRects,
  mossLevel,
  paletteColours,
  parsePxmap,
  zoomFor,
} from '../px.mjs'

const palettes = loadPalettes()
const GOLDEN = fileURLToPath(new URL('../golden/', import.meta.url))

const px = (body, header = {}) => {
  const h = {
    id: 'objects-test-pixel',
    name: 'Test',
    tags: 'a, b, c',
    category: 'objects',
    view: 'icon',
    grid: '3x2',
    palette: 'meadow-24',
    author: 'test',
    ...header,
  }
  return `${Object.entries(h)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n')}\nlegend:\n  . = none\n  K = ink\n  G = grass.light\n${body}`
}
const rules = (r) => r.errors.map((e) => e.rule)

test('a still builds a crisp SVG in art pixels with one path per colour', () => {
  const r = compilePx(px('pixels\nKKG\nK.G\n'), palettes)
  assert.deepEqual(r.errors, [])
  assert.match(
    r.svg,
    /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 3 2" width="999" height="666" shape-rendering="crispEdges">/,
  )
  assert.equal(r.svg.match(/<path /g).length, 2)
  assert.match(
    r.svg,
    /<path data-gladoffice-swatch="ink" fill="#2A1F33" d="M0 0h2v1h-2zM0 1h1v1h-1z"\/>/,
  )
  assert.match(
    r.svg,
    /<path data-gladoffice-swatch="grass.light" fill="#82D45C" d="M2 0h1v2h-1z"\/>/,
  )
  const meta = JSON.parse(/<gladoffice:asset[^>]*>(.*)<\/gladoffice:asset>/.exec(r.svg)[1])
  assert.equal(meta.style, 'pixel')
  assert.equal(meta.rig, 'none')
  assert.deepEqual(meta.pixel, { grid: [3, 2], zoom: 333, palette: 'meadow-24' })
  assert.deepEqual(meta.swatches, [
    { id: 'ink', color: '#2A1F33' },
    { id: 'grass', color: '#43A84B', tones: { light: '#82D45C' } },
  ])
})

test('runs merge into rectangles: a solid block is one rectangle', () => {
  const rects = mergeRects([
    ['a', 'a', null],
    ['a', 'a', 'b'],
  ])
  assert.deepEqual(rects.get('a'), [[0, 0, 2, 2]])
  assert.deepEqual(rects.get('b'), [[2, 1, 1, 1]])
})

test('the zoom is the largest whole number that keeps the longer side at most 1000', () => {
  assert.equal(zoomFor([16, 24]), 41)
  assert.equal(zoomFor([16, 16]), 62)
  assert.equal(zoomFor([128, 40]), 7)
  assert.equal(zoomFor([5, 7]), 142)
})

test('frames become swappable groups and only the first shows', () => {
  const r = compilePx(
    px('frame a-1\nKKG\nK.G\nframe a-2\nGKK\nG.K\n', { fps: 8, clip: 'a = a-1 a-2' }),
    palettes,
  )
  assert.deepEqual(r.errors, [])
  const groups = r.svg.match(/<g [^>]*>/g)
  assert.deepEqual(groups, [
    '<g data-gladoffice-bone="sprite" data-gladoffice-slot="sprite" data-gladoffice-skin="a-1">',
    '<g data-gladoffice-bone="sprite" data-gladoffice-slot="sprite" data-gladoffice-skin="a-2" opacity="0">',
  ])
  const meta = JSON.parse(/<gladoffice:asset[^>]*>(.*)<\/gladoffice:asset>/.exec(r.svg)[1])
  assert.equal(meta.rig, 'frames')
  assert.deepEqual(meta.pixel.frames, { fps: 8, clips: { a: ['a-1', 'a-2'] } })
})

test('letters outside the legend, colours outside the palette and ragged grids fail', () => {
  assert.ok(rules(compilePx(px('pixels\nKXG\nK.G\n'), palettes)).includes('rows'))
  assert.ok(rules(compilePx(px('pixels\nKKGG\nK.G\n'), palettes)).includes('rows'))
  assert.ok(rules(compilePx(px('pixels\nKKG\n'), palettes)).includes('rows'))
  const offPalette = px('pixels\nKKG\nK.G\n').replace('grass.light', 'grass.deep')
  assert.ok(rules(compilePx(offPalette, palettes)).includes('palette'))
  assert.ok(
    rules(compilePx(px('pixels\nKKG\nK.G\n', { palette: 'nes' }), palettes)).includes('palette'),
  )
  const badLegend = px('pixels\nKKG\nK.G\n').replace('  . = none', '  . = ink')
  assert.ok(rules(compilePx(badLegend, palettes)).includes('legend'))
})

test('an animated asset needs clips naming its frames, and frames of one size', () => {
  const two = 'frame a-1\nKKG\nK.G\nframe a-2\nGKK\nG.K\n'
  assert.ok(rules(compilePx(px(two, { fps: 8 }), palettes)).includes('clip'))
  assert.ok(rules(compilePx(px(two, { clip: 'a = a-1 a-2' }), palettes)).includes('fps'))
  assert.ok(rules(compilePx(px(two, { fps: 8, clip: 'a = a-1 a-3' }), palettes)).includes('clip'))
  const ragged = 'frame a-1\nKKG\nK.G\nframe a-2\nGKK\n'
  assert.ok(
    rules(compilePx(px(ragged, { fps: 8, clip: 'a = a-1 a-2' }), palettes)).includes('rows'),
  )
  assert.ok(rules(compilePx(px('pixels\nKKG\nK.G\n', { fps: 8 }), palettes)).includes('clip'))
})

test('a side-view character whose feet leave the ground line in a grounded frame warns', () => {
  const body = 'frame idle-1\nKKG\nK.G\nframe walk-1\nKKG\n...\nframe jump\nKKG\n...\n'
  const r = compilePx(
    px(body, { category: 'people', view: 'side', fps: 8, clip: 'a = idle-1 walk-1 jump' }),
    palettes,
  )
  assert.deepEqual(r.errors, [])
  assert.deepEqual(
    r.warnings.map((w) => w.rule),
    ['ground'],
  )
  assert.match(r.warnings[0].message, /walk-1/)
})

test('the list row fixes grid, palette, frames, clips, tile, category, view and name', () => {
  const asset = compilePx(px('pixels\nKKG\nK.G\n'), palettes).asset
  const row = {
    id: asset.id,
    name: 'Test',
    category: 'objects',
    view: 'icon',
    grid: '3x2',
    palette: 'meadow-24',
    frames: 0,
  }
  assert.deepEqual(checkAgainstRow(asset, row), [])
  assert.equal(checkAgainstRow(asset, { ...row, grid: '16x16', frames: 4 }).length, 2)
  assert.equal(checkAgainstRow(asset, undefined).length, 1)
  assert.equal(checkAgainstRow(asset, { ...row, tile: 'fill' }).length, 1)
  const anim = compilePx(
    px('frame a-1\nKKG\nK.G\nframe a-2\nGKK\nG.K\n', { fps: 8, clip: 'a = a-1 a-2' }),
    palettes,
  ).asset
  const animRow = {
    ...row,
    frames: 2,
    frame_names: ['a-1', 'a-2'],
    clips: { a: ['a-1', 'a-2'] },
    fps: 8,
  }
  assert.deepEqual(checkAgainstRow(anim, animRow), [])
  assert.equal(checkAgainstRow(anim, { ...animRow, frame_names: ['a-2', 'a-1'], fps: 6 }).length, 2)
})

test('the golden samples validate, and their SVGs are what the converter makes', () => {
  const files = collectPx([GOLDEN])
  assert.equal(files.length, 5)
  const results = validate(files, { palettes })
  for (const r of results) assert.deepEqual([r.id, r.errors, r.warnings], [r.id, [], []])
})

test('moss-4 levels follow lightness', () => {
  assert.deepEqual(['#1D1B27', '#6E6B86', '#4D93D0', '#F3EFE0'].map(mossLevel), [0, 1, 2, 3])
})

test('the contact sheet holds every asset and map, and lists failures', () => {
  const data = sheetData(collectPx([GOLDEN]), [`${GOLDEN}demo.pxmap`], palettes)
  assert.equal(data.assets.length, 5)
  assert.equal(data.failed.length, 0)
  assert.equal(data.maps[0].legend.s, 'tiles-pf-stone-top-pixel')
  const html = sheetHtml(data)
  assert.match(html, /^<!doctype html>/)
  assert.ok(!html.includes('__DATA__'))
  assert.deepEqual(parsePxmap('cell: 8x8\nlegend:\n  a = x-pixel\nrows:\naa\n').cell, [8, 8])
})

test('seams flags pieces of one set whose facing edges differ, and passes matching ones', async () => {
  const { checkTileSeams } = await import('../seams.mjs')
  const piece = (id, piece, rows) =>
    compilePx(
      px(rows, { id, category: 'tiles', grid: '2x2', tile: `slice3 set t piece ${piece}` }),
      palettes,
    ).asset
  const left = piece('tiles-l-pixel', 'left', 'pixels\nKG\nKG\n')
  const good = piece('tiles-m-pixel', 'middle', 'pixels\nGG\nGG\n')
  const bad = piece('tiles-m-pixel', 'middle', 'pixels\nKG\nGG\n')
  assert.equal(checkTileSeams([left, good]).size, 0)
  const found = checkTileSeams([left, bad])
  assert.deepEqual([...found.keys()], ['tiles-l-pixel', 'tiles-m-pixel'])
  assert.match(found.get('tiles-l-pixel').errors[0].message, /differ in 1 pixels/)
})

test('compose draws a map as one crisp SVG and a whole-scale PNG, optionally in moss-4', async () => {
  const { composeMap, composedSvg, composedPng, loadAssets } = await import('../compose.mjs')
  const assets = loadAssets([GOLDEN], palettes)
  const map = parsePxmap(
    'cell: 16x16\nlegend:\n  s = tiles-pf-stone-top-pixel\n  x = no-such-pixel\n  . = none\nrows:\nss\n.x\n',
  )
  const grid = composeMap(map, assets)
  assert.deepEqual([grid.width, grid.height, grid.missing], [32, 32, ['no-such-pixel']])
  const stone = assets.get('tiles-pf-stone-top-pixel')
  const first = stone.colours.get(stone.asset.frames[0].pixels[0][0])
  assert.equal(grid.pixels[0][16], first)
  assert.equal(grid.pixels[20][0], null)
  const svg = composedSvg(grid)
  assert.match(svg, /viewBox="0 0 32 32" width="992" height="992" shape-rendering="crispEdges"/)
  const png = composedPng(grid, 3)
  assert.equal(png.readUInt32BE(16), 96)
  assert.equal(png.readUInt32BE(20), 96)
  const moss = new Set(
    composeMap(map, assets, { palette: palettes['moss-4'] }).pixels.flat().filter(Boolean),
  )
  const shades = new Set([
    palettes['moss-4'].swatches[0].color,
    ...Object.values(palettes['moss-4'].swatches[0].tones),
  ])
  assert.ok([...moss].every((c) => shades.has(c)))
})

test('check-picture passes a composed whole-scale picture and fails blur and foreign colours', async () => {
  const { composeMap, composedPng, loadAssets } = await import('../compose.mjs')
  const { checkPicture, decodePng } = await import('../check-picture.mjs')
  const assets = loadAssets([GOLDEN], palettes)
  const map = parsePxmap('cell: 16x16\nlegend:\n  s = tiles-pf-stone-top-pixel\nrows:\nss\n')
  const pic = decodePng(composedPng(composeMap(map, assets), 4))
  const colours = new Set(paletteColours(palettes['meadow-24']).values())
  assert.deepEqual(checkPicture(pic, { scale: 4, colours }), [])
  assert.match(checkPicture(pic, { scale: 3, colours })[0], /not a whole number/)
  const blurred = { ...pic, rgba: Buffer.from(pic.rgba) }
  blurred.rgba.set([1, 2, 3, 255], 4)
  const problems = checkPicture(blurred, { scale: 4, colours })
  assert.ok(problems.some((p) => /not one colour/.test(p)))
  assert.ok(problems.some((p) => /outside the palette/.test(p)))
})

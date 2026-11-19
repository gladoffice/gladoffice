// SPDX-License-Identifier: Apache-2.0
// node --test tools/svg-assets/pixel/tests/insert.test.mjs
// docs/spec/svg-asset-library.md, 15. Pixel assets, Insert for templates.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { insertAsset, insertMap, run } from '../insert.mjs'
import { composeMap, loadAssets } from '../compose.mjs'
import { loadPalettes, parsePxmap } from '../px.mjs'

const palettes = loadPalettes()
const GOLDEN = fileURLToPath(new URL('../golden/', import.meta.url))
const BOTANIST = 'people-pf-botanist-pixel'
const STONE = 'tiles-pf-stone-top-pixel'

const tempDirs = []
after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a library folder with the botanist in its bundle, and a packs.json pinning that bundle */
function library() {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-pixel-insert-'))
  tempDirs.push(dir)
  const svg = readFileSync(join(GOLDEN, `${BOTANIST}.svg`), 'utf8')
  mkdirSync(join(dir, 'library', 'bundles'), { recursive: true })
  writeFileSync(
    join(dir, 'library', 'bundles', 'people--pixel.json'),
    JSON.stringify({ version: 1, assets: { [BOTANIST]: svg } }),
  )
  writeFileSync(
    join(dir, 'packs.json'),
    JSON.stringify({
      version: 1,
      files: {
        'apps/svg/library/bundles/people--pixel.json': ['00', 1, 'svg-library-test-01.tar'],
      },
    }),
  )
  return { library: join(dir, 'library'), packs: join(dir, 'packs.json') }
}

/** every element of a tree, the root first */
const all = (el) => [el, ...(el.children ?? []).flatMap(all)]
const shapes = (el) => all(el).filter((e) => e.type === 'shape')

test('insert places a library pixel asset at a whole scale with assetId, assetPack and snapped position', async () => {
  const { library: lib, packs } = library()
  const notes = []
  const el = await insertAsset(BOTANIST, {
    library: lib,
    packs,
    sources: [],
    scale: 3,
    x: 100,
    y: 31,
    note: (n) => notes.push(n),
  })
  assert.equal(el.type, 'group')
  assert.equal(el.assetId, BOTANIST)
  assert.equal(el.assetPack, 'svg-library-test-01')
  // the grid's top left snapped to multiples of 3: 99, 30; the group is the painted box in it
  assert.equal((el.x - 99) % 3, 0)
  assert.equal((el.y - 30) % 3, 0)
  assert.ok(el.x >= 99 && el.y >= 30 && el.x + el.width <= 99 + 16 * 3)
  assert.equal(el.y + el.height, 30 + 24 * 3)
  assert.equal(notes.length, 1)
  // every box is whole art pixels at 3x
  for (const e of all(el).slice(1))
    for (const k of ['x', 'y', 'width', 'height']) assert.equal(e[k] % 3, 0, `${e.id}.${k}`)
  // read from the .px instead: the same elements, no pack
  const fromPx = await insertAsset(BOTANIST, {
    library: null,
    sources: [GOLDEN],
    scale: 3,
    x: 99,
    y: 30,
  })
  assert.equal(fromPx.assetPack, undefined)
  assert.deepEqual({ ...fromPx, assetPack: 'svg-library-test-01' }, el)
})

test('insert refuses a scale that is not a whole number', async () => {
  for (const scale of [2.5, 0, -1, Number.NaN])
    await assert.rejects(insertAsset(STONE, { library: null, sources: [GOLDEN], scale }), /whole/)
  const { code } = await run([STONE, GOLDEN, '--scale', '1.5'])
  assert.equal(code, 2)
})

test('insert plays the chosen clip and mirrors with --flip', async () => {
  const base = { library: null, sources: [GOLDEN], scale: 4 }
  const idle = await insertAsset(BOTANIST, base)
  const walk = await insertAsset(BOTANIST, { ...base, clip: 'walk' })
  assert.deepEqual(Object.keys(idle.assetFrames.clips)[0], 'idle')
  assert.deepEqual(Object.keys(walk.assetFrames.clips)[0], 'walk')
  const playing = (el) => el.children.filter((p) => p.animations?.length).map((p) => p.assetFrame)
  assert.deepEqual(playing(walk), ['idle-1', 'walk-1', 'walk-2', 'walk-3', 'walk-4'])
  assert.equal(walk.children.find((p) => p.assetFrame === 'walk-1').animations[0].duration, 500)
  await assert.rejects(insertAsset(BOTANIST, { ...base, clip: 'dance' }), /no clip "dance"/)

  const flipped = await insertAsset(BOTANIST, { ...base, flip: true })
  // the painted box mirrored inside the 64 px grid
  assert.equal(flipped.x, 64 - idle.x - idle.width)
  const [a, b] = [idle.children[0], flipped.children[0]]
  assert.equal(b.x, idle.width - a.x - a.width)
  assert.deepEqual(b.pivot, [Math.round((100 - a.pivot[0]) * 10) / 10, a.pivot[1]])
  const [sa, sb] = [shapes(a)[0], shapes(b)[0]]
  assert.equal(sb.x, a.width - sa.x - sa.width)
  // M x y → M 100-x y
  const first = (p) =>
    p
      .match(/-?[\d.]+/g)
      .slice(0, 2)
      .map(Number)
  const [ax, ay] = first(sa.path)
  assert.deepEqual(first(sb.path), [100 - ax, ay])
  assert.equal(flipped.assetRig.bones.sprite.pivot[0], 100 - idle.assetRig.bones.sprite.pivot[0])
})

test('insert recolours to moss-4 as compose does', async () => {
  const moss = palettes['moss-4']
  const shades = new Set([moss.swatches[0].color, ...Object.values(moss.swatches[0].tones)])
  const el = await insertAsset(STONE, { library: null, sources: [GOLDEN], palette: 'moss-4' })
  const fills = new Set(shapes(el).map((s) => s.fill))
  assert.ok(
    [...fills].every((c) => shades.has(c)),
    [...fills].join(),
  )
  for (const s of el.assetSwatches) {
    assert.ok(shades.has(s.color))
    for (const t of Object.values(s.tones ?? {})) assert.ok(shades.has(t))
  }
  // the same colours as the composed map of that tile alone
  const grid = composeMap(
    parsePxmap(`cell: 16x16\nlegend:\n  s = ${STONE}\nrows:\ns\n`),
    loadAssets([GOLDEN], palettes),
    { palette: moss },
  )
  assert.deepEqual([...fills].sort(), [...new Set(grid.pixels.flat().filter(Boolean))].sort())
})

test('insert places a composed map as one group with the ids it uses', async () => {
  const map = join(GOLDEN, 'demo.pxmap')
  const el = await insertMap(map, { sources: [GOLDEN], scale: 2, x: 9.4, y: 0 })
  assert.equal(el.type, 'group')
  assert.equal(el.name, 'demo')
  assert.deepEqual(el.assetIds, ['buildings-td-shop-bakery-pixel', STONE])
  assert.equal(el.assetId, undefined)
  assert.equal(el.assetSwatches, undefined)
  // one shape per colour, straight in the group
  assert.ok(el.children.every((c) => c.type === 'shape'))
  assert.equal(new Set(el.children.map((c) => c.fill)).size, el.children.length)
  // the bottom row of stone spans the map's 7 cells: 7 × 16 × 2 px, from x 10 (snapped)
  assert.equal(el.x, 10)
  assert.equal(el.width, 7 * 16 * 2)
  await assert.rejects(
    insertMap(map, { sources: [join(GOLDEN, `${STONE}.px`)] }),
    /not found: buildings-td-shop-bakery-pixel/,
  )
})

test('insert ids are deterministic with a prefix', async () => {
  const opts = { library: null, sources: [GOLDEN], prefix: 'hero' }
  const a = await insertAsset(BOTANIST, opts)
  const b = await insertAsset(BOTANIST, opts)
  assert.deepEqual(a, b)
  const ids = all(a).map((e) => e.id)
  assert.equal(ids[0], 'hero')
  assert.deepEqual(ids.slice(1, 4), ['hero-1', 'hero-2', 'hero-3'])
  assert.equal(new Set(ids).size, ids.length)
  // default prefix: the asset id; the CLI prints the same JSON
  assert.equal((await insertAsset(STONE, { library: null, sources: [GOLDEN] })).id, STONE)
  const { code, text } = await run([BOTANIST, GOLDEN, '--prefix', 'hero', '--library', 'none'])
  assert.equal(code, 0)
  assert.deepEqual(JSON.parse(text), a)
})

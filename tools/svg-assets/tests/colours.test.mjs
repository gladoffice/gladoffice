// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 14: the index's `colours`, an asset's main colours.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { COLOUR_NAMES, hasColour } from '@gladoffice/platform/picture-colours.mjs'
import { assetColours } from '../lib/colours.mjs'
import { reindexLibrary } from '../import.mjs'

const tempDirs = []
after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** the colour names of an index's bits */
const names = (bits) => COLOUR_NAMES.filter((name) => hasColour(bits, name))
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`

test("a drawing's main colours are its largest painted areas, named as the image library names a colour", () => {
  // red 60 %, blue 30 % (a gradient of two blues), yellow 10 %: below 12 %, not a main colour
  const drawing = svg(
    '<defs><linearGradient id="g"><stop offset="0" stop-color="#2F5DA8"/><stop offset="1" style="stop-color:#1E40C0"/></linearGradient></defs>' +
      '<rect width="100" height="60" fill="#D62828"/>' +
      '<path d="M0 60 H100 V90 H0Z" fill="url(#g)"/>' +
      '<rect y="90" width="100" height="10" fill="#f2d028"/>',
  )
  assert.deepEqual(names(assetColours(drawing)), ['red', 'blue'])
  // a stroke counts its length times its width: a thick green outline outweighs a small fill
  const outline = svg(
    '<rect x="10" y="10" width="20" height="20" fill="#111"/>' +
      '<polyline points="0,50 100,50" fill="none" stroke="#3a9d3a" stroke-width="10"/>',
  )
  assert.deepEqual(names(assetColours(outline)), ['green', 'black'])
  // no name reaches 12 % of the area: the largest stays; nothing painted: no colours
  const many = svg(
    COLOUR_NAMES.slice(0, 9)
      .map(
        (_, i) =>
          `<rect x="${i * 10}" width="10" height="${i === 3 ? 11 : 10}" fill="${['#D62828', '#F28C28', '#F2D028', '#3A9D3A', '#2A9D8F', '#2F5DA8', '#7B3FA0', '#E86FA6', '#6B4226'][i]}"/>`,
      )
      .join(''),
  )
  assert.deepEqual(names(assetColours(many)), ['green'])
  assert.equal(assetColours(svg('<rect width="10" height="10" fill="none"/>')), 0)
})

test("a group's fill and opacity reach its shapes", () => {
  // the group's blue fills the unpainted circle; the half-transparent group halves the orange
  const drawing = svg(
    '<g fill="#2F5DA8"><circle cx="30" cy="30" r="20"/></g>' +
      '<g opacity="0.5"><rect x="0" y="60" width="100" height="40" style="fill:#F28C28"/></g>' +
      '<g style="display:none"><rect width="100" height="100" fill="#D62828"/></g>',
  )
  // blue ≈ 1,250, orange 4,000 × 0.5 = 2,000; the hidden red counts for nothing
  assert.deepEqual(names(assetColours(drawing)), ['orange', 'blue'])
  // fill-opacity and an inherited stroke-width
  const faded = svg(
    '<g stroke-width="40"><rect width="100" height="100" fill="#D62828" fill-opacity="0.01"/>' +
      '<line x1="0" y1="50" x2="100" y2="50" stroke="#111111"/></g>',
  )
  assert.deepEqual(names(assetColours(faded)), ['black'])
})

test("a path's subpaths each count their whole area, whichever way they are drawn", () => {
  // two red squares of 100 each, drawn in opposite directions, beside a blue one of 150
  const squares = svg(
    '<path d="M0 0 H10 V10 H0 Z M20 0 V10 H30 V0 Z" fill="#D62828"/>' +
      '<rect x="40" width="15" height="10" fill="#2F5DA8"/>',
  )
  assert.deepEqual(names(assetColours(squares)), ['red', 'blue'])
  // two adjacent squares sharing an edge (the review's case): one is not a hole in the other
  const adjacent = svg('<path d="M10 0 V10 H0 V0 Z M10 0 H20 V10 H10 Z" fill="#D62828"/>')
  assert.deepEqual(names(assetColours(adjacent)), ['red'])
  // overlapping petals: a red one starts inside a white one and still counts whole
  const petals = svg(
    '<path d="M0 0 H20 V20 H0 Z M10 10 H30 V30 H10 Z" fill="#FFFFFF"/>' +
      '<path d="M5 5 H25 V25 H5 Z M15 15 H35 V35 H15 Z" fill="#D62828"/>',
  )
  assert.deepEqual(names(assetColours(petals)).sort(), ['red', 'white'])
  // a ring counts its hole as paint (400, not 76): a colour that is there is never missed
  const ring = svg(
    '<path d="M0 0 H20 V20 H0 Z M1 1 V19 H19 V1 Z" fill="#D62828"/>' +
      '<rect x="50" width="35" height="20" fill="#2F5DA8"/>',
  )
  assert.deepEqual(names(assetColours(ring)), ['red', 'blue'])
})

/**
 * A library folder: one bundle holding `assets` (id → fill; none without `bundles`) and an
 * index from before the field listing `indexed` (id → batch).
 */
function library(assets, indexed, { bundles = true, index = true } = {}) {
  const out = mkdtempSync(join(tmpdir(), 'svg-lib-reindex-'))
  tempDirs.push(out)
  const meta = (id) =>
    JSON.stringify({
      id,
      name: id,
      tags: [],
      category: 'objects',
      style: 'flat-cut',
      rig: 'none',
      format: 'glad-svg-asset',
      schema: 1,
      view: 'side',
      ground: null,
      size: null,
      swatches: [{ id: 'body', color: '#D62828' }],
      bones: {},
      poses: {},
      author: 'test',
    })
  const text = (id, fill) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">` +
    `<metadata><gladoffice:asset xmlns:gladoffice="https://gladoffice.com/ns/svg-asset/1">${meta(id)}</gladoffice:asset></metadata>` +
    `<rect width="100" height="100" fill="${fill}"/></svg>`
  if (bundles) {
    mkdirSync(join(out, 'bundles'), { recursive: true })
    writeFileSync(
      join(out, 'bundles', 'objects--flat-cut.json'),
      JSON.stringify({
        version: 1,
        assets: Object.fromEntries(
          Object.entries(assets).map(([id, fill]) => [id, text(id, fill)]),
        ),
      }),
    )
  }
  if (index)
    writeFileSync(
      join(out, 'index.json'),
      JSON.stringify({
        format: 'glad-svg-library',
        schema: 1,
        license: 'CC0-1.0',
        assets: Object.entries(indexed).map(([id, batch]) => ({ id, batch })),
      }),
    )
  return out
}
const BALL = 'objects-ball-flat-cut'
const CUP = 'objects-cup-flat-cut'
const IMPORT = join(import.meta.dirname, '..', 'import.mjs')
const run = (...args) => spawnSync(process.execPath, [IMPORT, ...args], { encoding: 'utf8' })

test('a reindex refuses a library whose index and bundles are not both there and the same assets, and changes nothing', async () => {
  // no bundles at all, then bundles without the cup, then a bundle asset the index lacks: the
  // index keeps every entry and batch
  for (const out of [
    library({}, { [BALL]: 'P3', [CUP]: 'P4' }, { bundles: false }),
    library({ [BALL]: '#D62828' }, { [BALL]: 'P3', [CUP]: 'P4' }),
    library({ [BALL]: '#D62828', [CUP]: '#2F5DA8' }, { [BALL]: 'P3' }),
  ]) {
    const before = readFileSync(join(out, 'index.json'), 'utf8')
    // no bundles: fetch the library; bundles there but not the index's: restore the pin
    await assert.rejects(
      reindexLibrary({ out, log: () => {} }),
      /fetch the library first|fetch --replace --only svg-library/,
    )
    assert.equal(readFileSync(join(out, 'index.json'), 'utf8'), before)
  }
  // an unfetched folder (neither file), or bundles without an index: no index is written
  for (const out of [
    library({}, {}, { bundles: false, index: false }),
    library({ [BALL]: '#D62828' }, {}, { index: false }),
  ]) {
    await assert.rejects(reindexLibrary({ out, log: () => {} }), /fetch the library first/)
    assert.equal(existsSync(join(out, 'index.json')), false)
  }
})

test("a reindex refuses bundles whose keys are not their assets' ids and an index naming an asset twice", async () => {
  // the cup's key holds a copy of the ball: the guard on keys alone would pass and the cup's
  // batch would be lost
  const copied = library({ [BALL]: '#D62828', [CUP]: '#2F5DA8' }, { [BALL]: 'P1', [CUP]: 'P2' })
  const bundle = join(copied, 'bundles', 'objects--flat-cut.json')
  const data = JSON.parse(readFileSync(bundle, 'utf8'))
  data.assets[CUP] = data.assets[BALL]
  writeFileSync(bundle, JSON.stringify(data))
  // the index names the ball twice against bundles of the ball and the cup
  const twice = library({ [BALL]: '#D62828', [CUP]: '#2F5DA8' }, {})
  const index = JSON.parse(readFileSync(join(twice, 'index.json'), 'utf8'))
  index.assets = [
    { id: BALL, batch: 'P1' },
    { id: BALL, batch: 'P1' },
  ]
  writeFileSync(join(twice, 'index.json'), JSON.stringify(index))
  for (const out of [copied, twice]) {
    const before = readFileSync(join(out, 'index.json'), 'utf8')
    // the files are there: the message names the stale index and the fetch that restores it
    await assert.rejects(reindexLibrary({ out, log: () => {} }), /fetch --replace/)
    await assert.rejects(reindexLibrary({ out, dryRun: true, log: () => {} }), /index\.json/)
    assert.equal(readFileSync(join(out, 'index.json'), 'utf8'), before)
  }
})

test('the reindex command takes --out and --dry-run and refuses other arguments', () => {
  const out = library({ [BALL]: '#D62828' }, { [BALL]: 'P3' })
  const before = readFileSync(join(out, 'index.json'), 'utf8')
  const dry = run('--reindex', '--dry-run', '--out', out)
  assert.equal(dry.status, 0, dry.stderr)
  assert.match(dry.stdout, /would write index\.json: 1 assets/)
  assert.equal(readFileSync(join(out, 'index.json'), 'utf8'), before)
  for (const args of [
    ['--reindex', '--out'],
    ['--reindex', '--batch', 'P9', '--out', out],
    // an option where the folder should be is not a folder
    ['--reindex', '--dry-run', '--out', '--batch'],
    // the option after --out is read in its place, before --dry-run is taken out
    ['--reindex', '--out', '--dry-run', out],
  ]) {
    const wrong = run(...args)
    assert.equal(wrong.status, 2, args.join(' '))
    assert.match(wrong.stderr, /usage: import\.mjs --reindex|needs a value/)
  }
  assert.equal(readFileSync(join(out, 'index.json'), 'utf8'), before)
  const real = run('--reindex', '--out', out)
  assert.equal(real.status, 0, real.stderr)
  assert.deepEqual(
    JSON.parse(readFileSync(join(out, 'index.json'), 'utf8')).assets.map((a) => names(a.colours)),
    [['red']],
  )
})

test('a reindex adds the colours and keeps every batch', async () => {
  const out = mkdtempSync(join(tmpdir(), 'svg-lib-reindex-'))
  tempDirs.push(out)
  const meta = (id, category, style) =>
    JSON.stringify({
      id,
      name: id,
      tags: [],
      category,
      style,
      rig: 'none',
      format: 'glad-svg-asset',
      schema: 1,
      view: 'side',
      ground: null,
      size: null,
      swatches: [{ id: 'body', color: '#D62828' }],
      bones: {},
      poses: {},
      author: 'test',
    })
  const asset = (id, category, style, fill) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">` +
    `<metadata><gladoffice:asset xmlns:gladoffice="https://gladoffice.com/ns/svg-asset/1">${meta(id, category, style)}</gladoffice:asset></metadata>` +
    `<rect width="100" height="100" fill="${fill}"/></svg>`
  mkdirSync(join(out, 'bundles'), { recursive: true })
  writeFileSync(
    join(out, 'bundles', 'objects--flat-cut.json'),
    JSON.stringify({
      version: 1,
      assets: {
        'objects-ball-flat-cut': asset('objects-ball-flat-cut', 'objects', 'flat-cut', '#D62828'),
        'objects-cup-flat-cut': asset('objects-cup-flat-cut', 'objects', 'flat-cut', '#2F5DA8'),
      },
    }),
  )
  // an index from before the field: the ball came in batch P3, the cup in none
  writeFileSync(
    join(out, 'index.json'),
    JSON.stringify({
      format: 'glad-svg-library',
      schema: 1,
      license: 'CC0-1.0',
      assets: [
        { id: 'objects-ball-flat-cut', batch: 'P3' },
        { id: 'objects-cup-flat-cut', batch: null },
      ],
    }),
  )
  await reindexLibrary({ out, log: () => {} })
  const index = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'))
  assert.deepEqual(
    index.assets.map(({ id, colours, batch }) => ({ id, colours: names(colours), batch })),
    [
      { id: 'objects-ball-flat-cut', colours: ['red'], batch: 'P3' },
      { id: 'objects-cup-flat-cut', colours: ['blue'], batch: null },
    ],
  )
  // the field sits after the swatches' count, before the poses
  const keys = Object.keys(index.assets[0])
  assert.equal(keys.indexOf('colours'), keys.indexOf('swatches') + 1)
  assert.equal(keys.indexOf('poses'), keys.indexOf('colours') + 1)
})

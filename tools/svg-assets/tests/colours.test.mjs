// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 14: the index's `colours`, an asset's main colours.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  // an index from before the field: the ball came in batch P3, the cup is not in it
  writeFileSync(
    join(out, 'index.json'),
    JSON.stringify({
      format: 'glad-svg-library',
      schema: 1,
      license: 'CC0-1.0',
      assets: [{ id: 'objects-ball-flat-cut', batch: 'P3' }],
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

// SPDX-License-Identifier: Apache-2.0
// node --test tools/svg-assets/pixel/tests/px-edit.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { collectPx, compilePx, loadPalettes, parsePx } from '../px.mjs'
import {
  addLegend,
  deleteFrame,
  freeLetter,
  insertFrame,
  pxModel,
  renameFrame,
  setFrameRows,
  writePx,
} from '../px-edit.mjs'

const palettes = loadPalettes()
const GOLDEN = fileURLToPath(new URL('../golden/', import.meta.url))
const goldens = collectPx([GOLDEN]).map((file) => readFileSync(file, 'utf8'))
const rowsOf = (text) => parsePx(text).frames.map((f) => f.rows.map((r) => r.text))

const ANIM = `# a comment
id: objects-test-pixel
name: Test
tags: a, b, c
category: objects
view: icon
grid: 3x2
palette: meadow-24
fps: 8
clip: a = a-1 a-2 a-1
author: test
legend:
  . = none
  K = ink

frame a-1
KK.
K..

frame a-2
.KK
..K
`

test('writing back the rows a frame already has changes nothing', () => {
  for (const text of [ANIM, ...goldens]) {
    const frames = rowsOf(text)
    frames.forEach((rows, i) => assert.equal(setFrameRows(text, i, rows), text))
  }
})

test('a painted pixel changes its row and no other line', () => {
  for (const text of [ANIM, ...goldens]) {
    const rows = rowsOf(text)[0]
    const y = rows.length - 1
    const row = rows[y]
    const letter = row[0] === '.' ? ([...row].find((c) => c !== '.') ?? 'K') : '.'
    const edited = [...rows]
    edited[y] = letter + row.slice(1)
    const out = setFrameRows(text, 0, edited)
    const before = text.split('\n')
    const after = out.split('\n')
    assert.equal(after.length, before.length)
    assert.deepEqual(
      before.flatMap((l, i) => (l === after[i] ? [] : [i])).length,
      edited[y] === row ? 0 : 1,
    )
    assert.deepEqual(rowsOf(out)[0], edited)
  }
})

test('frames can be added, renamed (clips follow) and deleted', () => {
  const added = insertFrame(ANIM, 0, 'a-3', ['K.K', '.K.'])
  assert.deepEqual(
    parsePx(added).frames.map((f) => f.name),
    ['a-1', 'a-3', 'a-2'],
  )
  assert.deepEqual(rowsOf(added)[1], ['K.K', '.K.'])
  const renamed = renameFrame(added, 0, 'b-1')
  assert.match(renamed, /^clip: a = b-1 a-2 b-1$/m)
  assert.match(renamed, /^frame b-1$/m)
  assert.equal(deleteFrame(added, 1), ANIM)
  assert.throws(() => deleteFrame(deleteFrame(ANIM, 1), 0))
})

test('a still becomes animated when a frame is added', () => {
  const still = ANIM.replace(/fps.*\n|clip.*\n/g, '')
    .replace(/frame a-1/, 'pixels')
    .split('\nframe a-2')[0]
  const out = insertFrame(`${still}\n`, 0, 'frame-2', ['...', '...'])
  assert.deepEqual(
    parsePx(out).frames.map((f) => f.name),
    ['frame-1', 'frame-2'],
  )
})

test('a legend entry is added at the end of the legend', () => {
  const out = addLegend(ANIM, 'g', 'grass.light')
  assert.match(out, / {2}K = ink\n {2}g = grass\.light\n\nframe a-1/)
  assert.equal(parsePx(out).legend.get('g'), 'grass.light')
  const bare = 'id: x-pixel\npixels\nK\n'
  assert.equal(addLegend(bare, 'K', 'ink'), 'id: x-pixel\nlegend:\n  K = ink\npixels\nK\n')
})

test('a free letter prefers the swatch initial', () => {
  assert.equal(freeLetter(new Map([['.', null]]), 'grass'), 'G')
  assert.equal(freeLetter(new Map([['.', null]]), 'grass.light'), 'g')
  assert.equal(freeLetter(new Map([['g', 'x']]), 'grass.light'), 'G')
  assert.equal(freeLetter({ G: 1, g: 1 }, 'grass.light'), 'A')
})

test('model and writer round-trip: same header, legend, frames and SVG', () => {
  for (const text of [ANIM, ...goldens]) {
    const written = writePx(pxModel(text))
    assert.equal(writePx(pxModel(written)), written)
    const a = compilePx(text, palettes)
    const b = compilePx(written, palettes)
    assert.deepEqual(b.errors, [])
    assert.equal(b.svg, a.svg)
  }
  assert.equal(writePx(pxModel(ANIM)), ANIM)
})

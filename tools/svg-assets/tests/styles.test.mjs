// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 4. Styles: the isometric and hand-drawn styles (owner, 2026-12-03).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { checkAsset } from '../lib/rules.mjs'

/** A fixture's text and file name (`invalid/` for the ones made to fail). */
function fixture(name) {
  const file = name.split('/').pop()
  return [readFileSync(new URL(`./fixtures/styles/${name}`, import.meta.url), 'utf8'), file]
}
const check = (name) => checkAsset(...fixture(name))
const rules = (result) => result.errors.map((e) => e.rule)
const warned = (result) => result.warnings.map((w) => w.rule)

/** The fixture's text with its metadata changed by `edit`. */
function withMeta(svg, edit) {
  const pattern = /(<gladoffice:asset[^>]*>)(.*?)(<\/gladoffice:asset>)/s
  const meta = JSON.parse(pattern.exec(svg)[2])
  edit(meta)
  return svg.replace(pattern, (_, a, _json, b) => `${a}${JSON.stringify(meta)}${b}`)
}

const CRATE = 'objects-crate-isometric.svg'
const MUG = 'objects-mug-hand-drawn.svg'

test('a valid isometric crate and a valid isometric house pass', () => {
  for (const name of [CRATE, 'buildings-cottage-isometric.svg']) {
    const result = check(name)
    assert.deepEqual(result.errors, [], name)
    assert.deepEqual(result.warnings, [], name)
  }
})

test('an isometric drawing in perspective fails iso-angle', () => {
  assert.ok(rules(check('invalid/objects-crate-perspective-isometric.svg')).includes('iso-angle'))
})

test('an isometric drawing that mixes the 30° and the 2:1 axes fails iso-angle', () => {
  const result = check('invalid/objects-crate-mixed-isometric.svg')
  assert.ok(result.errors.some((e) => e.rule === 'iso-angle' && /2:1/.test(e.message)))
  // The 2:1 axes alone are a whole isometric drawing.
  const [text, file] = fixture(CRATE)
  // x = 500 + (x − 500) ÷ 0.866 brings the 30° axes to 2:1 (tan 26.57° = 0.5 = tan 30° × 0.866).
  const twoToOne = text.replace(/d="([^"]+)"/g, (_, d) => {
    let i = 0
    const out = d.replace(/-?\d+(?:\.\d+)?/g, (n) => {
      i++
      return i % 2 ? String(Math.round((500 + (Number(n) - 500) / 0.866) * 10) / 10) : n
    })
    return `d="${out}"`
  })
  assert.deepEqual(checkAsset(twoToOne, file).errors, [])
})

test('an isometric swatch in four colours fails iso-faces', () => {
  assert.ok(rules(check('invalid/objects-crate-four-tones-isometric.svg')).includes('iso-faces'))
  // a face that takes its colour and swatch from a group counts too
  const [text, file] = fixture('invalid/objects-crate-four-tones-isometric.svg')
  const grouped = text.replace(
    /<path (d="[^"]+") fill="#8C5E2B" data-gladoffice-swatch="wood.deep"\/>/,
    '<g fill="#8C5E2B" data-gladoffice-swatch="wood.deep"><path $1/></g>',
  )
  assert.notEqual(grouped, text)
  assert.ok(rules(checkAsset(grouped, file)).includes('iso-faces'))
})

test('isometric refuses gradients, outlines round filled shapes, a standard rig and a side view', () => {
  const [text, file] = fixture(CRATE)
  const gradient = text
    .replace(
      '</metadata>',
      '</metadata><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#D9A45B" data-gladoffice-swatch="wood"/><stop offset="1" stop-color="#8C5E2B" data-gladoffice-swatch="wood.deep"/></linearGradient></defs>',
    )
    .replace('fill="#D9A45B" data-gladoffice-swatch="wood"/>', 'fill="url(#g)"/>')
  assert.ok(rules(checkAsset(gradient, file)).includes('style'))
  const outlined = text.replace(
    'fill="#2F6B57" data-gladoffice-swatch="primary"',
    'fill="#2F6B57" stroke="#2F6B57" stroke-width="4" data-gladoffice-swatch="primary"',
  )
  assert.ok(rules(checkAsset(outlined, file)).includes('style'))
  const side = checkAsset(
    withMeta(text, (m) => (m.view = 'side')),
    file,
  )
  assert.ok(side.errors.some((e) => e.rule === 'style' && /three-quarter/.test(e.message)))
  const rigged = checkAsset(
    withMeta(text, (m) => (m.rig = 'humanoid-v1')),
    file,
  )
  assert.ok(rigged.errors.some((e) => e.rule === 'style' && /rig/.test(e.message)))
})

test('a valid hand-drawn mug and a valid hand-drawn leaf pass', () => {
  for (const name of [MUG, 'nature-leaf-hand-drawn.svg']) {
    const result = check(name)
    assert.deepEqual(result.errors, [], name)
    assert.deepEqual(result.warnings, [], name)
  }
})

test('a hand-drawn circle, rect or line element fails hand-path', () => {
  const result = check('invalid/objects-mug-shapes-hand-drawn.svg')
  const paths = result.errors.filter((e) => e.rule === 'hand-path')
  assert.equal(paths.length, 3)
  assert.match(paths.map((e) => e.message).join(' '), /rect.*circle.*line/s)
})

test('a hand-drawn stroke with square caps or outside 3 to 16 fails hand-stroke', () => {
  const strokes = check('invalid/objects-mug-square-caps-hand-drawn.svg').errors.filter(
    (e) => e.rule === 'hand-stroke',
  )
  assert.equal(strokes.length, 2)
  assert.match(strokes[0].message, /round/)
  assert.match(strokes[1].message, /3 to 16/)
  const [text, file] = fixture(MUG)
  const thick = text.replace('stroke-width="8"', 'stroke-width="18"')
  assert.ok(rules(checkAsset(thick, file)).includes('hand-stroke'))
})

test("a hand-drawn physical object's stroke is outside the line weights", () => {
  const [text, file] = fixture(MUG)
  const handle = text.replace(
    'stroke-width="10" stroke-linecap="round" stroke-linejoin="round" data-gladoffice-swatch="outline"/>\n<path d="M700 470',
    'stroke-width="24" stroke-linecap="round" stroke-linejoin="round" data-gladoffice-swatch="outline" data-gladoffice-stroke-object="mug-handle"/>\n<path d="M700 470',
  )
  assert.notEqual(handle, text)
  assert.deepEqual(checkAsset(handle, file).errors, [])
})

test('a hand-drawn file with more than eight colours fails hand-palette', () => {
  assert.ok(
    rules(check('invalid/objects-mug-many-colours-hand-drawn.svg')).includes('hand-palette'),
  )
})

test('hand-drawn takes two to six swatches and 80 KB', () => {
  const [text, file] = fixture(MUG)
  const one = withMeta(text, (m) => m.swatches.splice(1))
  assert.ok(rules(checkAsset(one, file)).includes('swatches'))
  const seven = withMeta(text, (m) => {
    for (const id of ['secondary', 'light', 'wood', 'ground'])
      m.swatches.push({ id, color: '#808080' })
  })
  assert.ok(rules(checkAsset(seven, file)).includes('swatches'))
  // A wobbly scribble repeated until the file is about 60 KB: over 40 KB, under 80 KB.
  const scribble =
    '<path d="M430 400 C440 410 450 390 460 400 C470 410 480 390 490 400" fill="none" stroke="#2B2A33" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" data-gladoffice-swatch="outline"/>'
  const grow = (bytes) => text.replace('</svg>', `${scribble.repeat(Math.ceil(bytes / 190))}</svg>`)
  const big = checkAsset(grow(58000), file)
  assert.ok(big.bytes > 40960 && big.bytes < 81920)
  assert.ok(!rules(big).includes('size'))
  assert.ok(rules(checkAsset(grow(84000), file)).includes('size'))
})

test('ruled hand-drawn lines warn hand-wobble', () => {
  const result = check('invalid/objects-box-ruled-hand-drawn.svg')
  assert.deepEqual(result.errors, [])
  assert.ok(warned(result).includes('hand-wobble'))
  assert.ok(!warned(check(MUG)).includes('hand-wobble'))
})

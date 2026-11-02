// SPDX-License-Identifier: MIT
import { test } from 'vitest'
import assert from 'node:assert/strict'
import { setAt } from './lib/json-text-edit.mjs'
import {
  fixEdits,
  gapPlan,
  inkGap,
  pairKey,
  textOverlapFindings,
} from './no-negative-text-gap-core.mjs'

const text = (id, role, fontSize, margin, extra = {}) => ({
  id,
  type: 'text',
  role,
  text: `${id} words`,
  fontSize,
  lineHeight: 1.2,
  x: 0,
  y: 0,
  width: 600,
  height: 100,
  layout: { width: 'fixed', height: 'hug', margin: { t: margin, r: 0, b: 0, l: 0 } },
  ...extra,
})
const column = (id, children) => ({
  id,
  type: 'group',
  x: 0,
  y: 0,
  width: 1440,
  height: 600,
  autoLayout: {
    direction: 'column',
    gap: 0,
    padding: { t: 0, r: 0, b: 0, l: 0 },
    align: 'start',
    justify: 'start',
  },
  layout: { width: 'fill', height: 'hug' },
  children,
})
const site = (...groups) => ({
  id: 'website-fixture-g1',
  category: 'website',
  width: 1440,
  height: 900,
  pages: [{ id: 'home', elements: groups }],
})
/** one drawn line per text: [top, bottom, left, right] */
const line = (top, bottom, left = 0, right = 500) => [[top, bottom, left, right]]

test('the ink gap counts only lines that share some width', () => {
  assert.equal(inkGap(line(0, 100), line(90, 120)), -10)
  assert.equal(inkGap(line(0, 100, 0, 300), line(90, 120, 400, 600)), null)
  assert.equal(
    inkGap(
      [
        [0, 50, 0, 500],
        [60, 100, 0, 200],
      ],
      line(110, 130, 300, 500),
    ),
    60,
  )
})

test('a text whose ink meets the text above gets the template own gap between the two inks', () => {
  const t = site(
    column('hero', [text('title', 'title', 66, 0), text('sub', 'subtitle', 20, -27.1)]),
    column('about', [text('a-title', 'title', 60, 0), text('a-sub', 'subtitle', 20, 12)]),
  )
  const { fixes, kept } = gapPlan(t, {
    0: {
      title: line(8, 145),
      sub: line(120, 200),
      'a-title': line(300, 370),
      'a-sub': line(391, 450),
    },
  })
  assert.equal(kept.length, 0)
  assert.equal(fixes.length, 1)
  const [f] = fixes
  assert.deepEqual([f.pair.el.id, f.inkGap, f.target, f.from, f.to], ['sub', -25, 21, -27.1, 18.9])
  assert.match(f.source, /same roles ×1/)
  // only that margin changes in the file
  const before = JSON.stringify(t, null, 2)
  let after = before
  for (const [path, value] of fixEdits(f)) after = setAt(after, path, value)
  const changed = after.split('\n').filter((l, i) => l !== before.split('\n')[i])
  assert.deepEqual(
    changed.map((l) => l.trim()),
    ['"t": 18.9,'],
  )
})

test('without a gap of its own the template takes one from the type sizes', () => {
  const t = site(
    column('c', [text('n', 'stat', 104, 0, { text: '4,300' }), text('l', 'stat-label', 17, -6.9)]),
  )
  const { fixes } = gapPlan(t, { 0: { n: line(10, 110), l: line(100, 120) } })
  // half the smaller size plus 0.15 of the larger: 8.5 + 15.6
  assert.equal(fixes[0].target, 24)
  assert.equal(fixes[0].to, -6.9 + 24 + 10)
  assert.equal(fixes[0].source, 'type sizes')
})

test('leaves a pulled-up text whose ink stays apart, side by side, a shadow or a backdrop glyph', () => {
  const t = site(
    column('a', [text('big', 'stat', 120, 0, { text: '7' }), text('unit', 'label', 16, -20)]),
    column('b', [text('n', 'stat', 88, 0, { text: '7.2' }), text('km', 'label', 23, -54)]),
    column('c', [
      text('t', 'title', 112, 0, { text: 'CLEAR' }),
      text('t2', 'title', 112, -200, { text: 'CLEAR' }),
    ]),
    column('d', [
      text('glyph', 'label', 420, 0, { text: '189' }),
      text('eyebrow', 'eyebrow', 14, -310),
    ]),
  )
  const { fixes, kept } = gapPlan(t, {
    0: {
      big: line(0, 100),
      unit: line(104, 120),
      n: line(0, 80, 0, 200),
      km: line(40, 60, 260, 300),
      t: line(0, 100),
      t2: line(20, 120),
      glyph: line(0, 300),
      eyebrow: line(80, 92),
    },
  })
  assert.equal(fixes.length, 0)
  assert.deepEqual(
    kept.map((k) => [k.pair.el.id, k.why]),
    [
      ['unit', 'apart'],
      ['km', 'side-by-side'],
      ['t2', 'shadow'],
      ['eyebrow', 'backdrop'],
    ],
  )
})

test('a shallow touch of a big short number is fixed, not taken for a backdrop', () => {
  const t = site(
    column('c', [text('n', 'stat', 42, 0, { text: '7' }), text('l', 'stat-label', 13, -4.5)]),
  )
  const { fixes } = gapPlan(t, { 0: { n: line(0, 30), l: line(29, 40) } })
  assert.equal(fixes.length, 1)
})

test('a breakpoint that carried the old margin follows, capped as the converter caps it', () => {
  const sub = text('sub', 'subtitle', 20, -27.1, {
    responsive: {
      tablet: { layout: { margin: { t: -27.1, r: 0, b: 0, l: 0 } } },
      phone: { layout: { margin: { t: 8 } } },
    },
  })
  const t = site(column('hero', [text('title', 'title', 66, 0), sub]))
  const { fixes } = gapPlan(t, { 0: { title: line(0, 140), sub: line(115, 200) } })
  const edits = fixEdits(fixes[0])
  assert.deepEqual(
    edits.map(([path, v]) => [path.slice(-5).join('.'), v]),
    [
      ['children.1.layout.margin.t', fixes[0].to],
      ['responsive.tablet.layout.margin.t', fixes[0].to],
    ],
  )
})

test('the validator flags a pulled-up text until it is measured with that margin', () => {
  const t = site(
    column('hero', [text('title', 'title', 66, 0), text('sub', 'subtitle', 20, -27.1)]),
  )
  assert.deepEqual(textOverlapFindings(t), [{ page: 0, id: 'sub', prev: 'title', margin: -27.1 }])
  assert.equal(
    pairKey(t, { page: 0, prev: { id: 'title' }, el: { id: 'sub' }, margin: -27.1 }),
    'home/title>sub@-27.1',
  )
  assert.deepEqual(textOverlapFindings(t, new Set(['home/title>sub@-27.1'])), [])
  assert.equal(textOverlapFindings(t, new Set(['home/title>sub@-12'])).length, 1)
})

// SPDX-License-Identifier: MIT
import { test } from 'vitest'
import assert from 'node:assert/strict'
import {
  applyProposals,
  classifyTemplate,
  floorPlan,
  isValueText,
  labelSizeNotes,
  proposalEdits,
  proposedSize,
  scanTemplate,
  smallThreshold,
  withEdits,
} from './label-sizes-core.mjs'

import { setScalarsAt } from '../tools/lib/json-text-edit.mjs'

/** half an em per character: a stand-in for the measured width */
const widthOf = (spec) => [...spec.text].length * spec.fontSize * 0.5

const text = (id, x, y, width, height, fontSize, str, extra = {}) => ({
  id,
  type: 'text',
  x,
  y,
  width,
  height,
  rotation: 0,
  opacity: 1,
  text: str,
  fontFamily: 'Mukta',
  fontSize,
  fontWeight: 400,
  italic: false,
  underline: false,
  strike: false,
  align: 'left',
  lineHeight: 1.3,
  letterSpacing: 0,
  color: '#222222',
  ...extra,
})
const shape = (id, x, y, width, height, extra = {}) => ({
  id,
  type: 'shape',
  x,
  y,
  width,
  height,
  rotation: 0,
  opacity: 1,
  shapeId: 'rect',
  fill: '#ffffff',
  strokeWidth: 0,
  ...extra,
})
const deck = (elements, extra = {}) => ({
  id: 'presentation-fixture-g1',
  category: 'presentation',
  width: 1920,
  height: 1080,
  pages: [{ id: 'p1', background: '#ffffff', elements }],
  ...extra,
})

/**
 * a row of three label and value pairs on a slide: the labels one style, the values 48 px;
 * `box` is each label's box width, `labels` their texts
 */
const row = (labels, box = [360, 360, 360], values = ['280 mm', '78', '14 q'], extra = {}) =>
  deck(
    labels.flatMap((label, i) => [
      text(`l${i + 1}`, 200 + i * 600, 300, box[i], 30, 22, label, { role: 'label', ...extra }),
      text(`v${i + 1}`, 200 + i * 600 + box[i] + 30, 286, 150, 60, 48, values[i], { role: 'stat' }),
    ]),
  )

/**
 * page 6 of presentation-seeds-of-the-thar-g31550: four label and value rows in two cards,
 * the cards' texts tilted by 1.5 degrees as in the template
 */
function seedsOfTheThar() {
  const rows = [
    ['Water', '280 mm', '420 mm', 466],
    ['Days to harvest', '78', '85', 578],
    ['Yield per acre', '9.5 q', '14 q', 690],
    ['Seed cost per acre', '₹0', '₹1,150', 802],
  ]
  const els = [
    shape('p6-frame', 50, 50, 1820, 980, { deco: 'ground' }),
    text('p6-eyebrow', 140, 120, 900, 30, 22, 'Comparison · one field in Bagru, kharif 2026', {
      role: 'eyebrow',
    }),
    text('p6-head', 136, 160, 1600, 100, 72, 'Local bajra drinks a third less', {
      role: 'heading',
    }),
    shape('p6-cardA', 150, 320, 780, 640, { deco: 'card' }),
    shape('p6-cardB', 1000, 340, 780, 640, { deco: 'card' }),
  ]
  rows.forEach(([label, a, b, y], i) => {
    els.push(
      text(`p6-la${i}`, 210, y + 14, 360, 30, 22, label, { role: 'label', rotation: -1.5 }),
      text(`p6-va${i}`, 600, y, 270, 60, 48, a, {
        role: 'stat',
        fontFamily: 'Rozha One',
        rotation: -1.5,
      }),
      text(`p6-lb${i}`, 1060, y + 34, 360, 30, 22, label, { role: 'label', rotation: 1.5 }),
      text(`p6-vb${i}`, 1450, y + 20, 270, 60, 48, b, {
        role: 'stat',
        fontFamily: 'Rozha One',
        rotation: 1.5,
      }),
    )
  })
  els.push(text('p6-pn', 1700, 1000, 120, 24, 16, '6 / 7', { role: 'page-number' }))
  return deck(els)
}

test('Seeds of the Thar page 6: the eight labels are one class A set, proposed 29 px', () => {
  const { sets, small } = classifyTemplate(seedsOfTheThar(), widthOf)
  assert.equal(sets.length, 1)
  const [set] = sets
  assert.equal(set.class, 'A', set.reasons.join('; '))
  assert.equal(set.members.length, 8)
  assert.equal(set.paired, 8)
  assert.equal(set.size, 29)
  assert.equal(set.shown, 29)
  for (const m of set.members) {
    assert.equal(m.size, 22)
    assert.equal(m.partner.size, 48)
    assert.equal(m.partner.kind, 'row')
  }
  assert.deepEqual(set.members.map((m) => [m.id, m.partner.id]).slice(0, 2), [
    ['p6-la0', 'p6-va0'],
    ['p6-lb0', 'p6-vb0'],
  ])
  // the eyebrow and the page number are small and left alone
  assert.deepEqual(small.map((s) => [s.id, s.why]).sort(), [
    ['p6-eyebrow', 'role eyebrow'],
    ['p6-pn', 'role page-number'],
  ])
})

test('an eyebrow with no role is left alone by its kicker shape, a label with a value is not', () => {
  const t = deck([
    text('k', 100, 100, 900, 30, 22, 'Comparison · one field in Bagru, kharif 2026'),
    text('big', 100, 140, 500, 120, 96, '73%'),
    text('l1', 800, 300, 300, 30, 22, 'Rainfall'),
    text('v1', 1150, 290, 200, 60, 48, '420 mm'),
    text('l2', 800, 400, 300, 30, 22, 'Days'),
    text('v2', 1150, 390, 200, 60, 48, '85'),
  ])
  const { sets, small } = classifyTemplate(t, widthOf)
  assert.deepEqual(sets.flatMap((s) => s.members.map((m) => m.id)).sort(), ['l1', 'l2'])
  assert.deepEqual(
    small.map((s) => [s.id, s.why]),
    [['k', 'kicker or sentence']],
  )
})

test('stacked: labels under big numbers form one A set that grows down from the same top edge', () => {
  const t = deck([
    text('v1', 200, 300, 300, 100, 80, '12k'),
    text('l1', 200, 405, 300, 30, 22, 'Visitors'),
    text('v2', 700, 300, 300, 100, 80, '3.4%'),
    text('l2', 700, 405, 300, 30, 22, 'Conversion'),
  ])
  const { sets } = classifyTemplate(t, widthOf)
  assert.equal(sets.length, 1)
  assert.equal(sets[0].class, 'A', sets[0].reasons.join('; '))
  for (const m of sets[0].members) assert.equal(m.partner.kind, 'stack')
  assert.equal(sets[0].members[0].grown.y, 405)
  assert.ok(sets[0].members[0].grown.h > 30)
})

test('a single pairing is a class B set: fewer than two labels with a value', () => {
  const { sets } = classifyTemplate(row(['Water'], [360], ['280 mm']), widthOf)
  assert.equal(sets.length, 1)
  assert.equal(sets[0].class, 'B')
  assert.deepEqual(sets[0].reasons, ['fewer than two labels with a value beside them'])
})

test('a row of three labels where one has no room: the whole set is B and nothing grows', () => {
  const t = row(['Water', 'Days to harvest', 'Seed cost per acre'], [360, 360, 100])
  const { sets } = classifyTemplate(t, widthOf)
  assert.equal(sets.length, 1)
  const [set] = sets
  assert.equal(set.class, 'B')
  assert.equal(set.size, undefined)
  assert.deepEqual(set.reasons, ['box too tight'])
  assert.deepEqual(
    set.failures.map((f) => f.detail),
    ['l3: 100 px box'],
  )
  assert.equal(set.members.length, 3)
})

test('a set takes the largest size every member fits, one size for all', () => {
  // "Days to harv" is 132 px wide at 22 px; in a 202 px box it fits at 28 px with a fifth to spare
  const t = row(['Water', 'Days to harv', 'Yield'], [360, 202, 360])
  const { sets } = classifyTemplate(t, widthOf)
  const [set] = sets
  assert.equal(set.class, 'A', set.reasons.join('; '))
  assert.equal(set.proposed, 29)
  assert.equal(set.size, 28)
  const after = applyProposals(t, sets)
  assert.deepEqual(
    after.pages[0].elements.filter((e) => e.role === 'label').map((e) => e.fontSize),
    [28, 28, 28],
  )
  // the values are untouched
  assert.deepEqual(
    after.pages[0].elements.filter((e) => e.role === 'stat').map((e) => e.fontSize),
    [48, 48, 48],
  )
})

test('a set whose tightest member would need under 1.15 times the size is B', () => {
  // 172 px for a 132 px text: 23 px at most, and 1.15 times 22 px is 26
  const t = row(['Water', 'Days to harv', 'Yield'], [360, 172, 360])
  const { sets } = classifyTemplate(t, widthOf)
  assert.equal(sets[0].class, 'B')
  assert.deepEqual(sets[0].reasons, ['box too tight'])
})

test('a set that fits only under the floor is B: apply never leaves a label under 28 px', () => {
  // 190 px for a 132 px text: 26 px at most, two under the floor of a slide
  const t = row(['Water', 'Days to harv', 'Yield'], [360, 190, 360])
  const [set] = classifyTemplate(t, widthOf).sets
  assert.equal(set.minSize, 28)
  assert.equal(set.class, 'B')
  assert.equal(set.size, undefined)
})

test('the value stays at least 1.4 times the new size: the smallest value caps the set', () => {
  const t = deck(
    [40, 48].flatMap((value, i) => [
      text(`l${i}`, 200, 300 + i * 100, 360, 30, 22, 'Water', { role: 'label' }),
      text(`v${i}`, 600, 286 + i * 100, 150, 60, value, '280 mm', { role: 'stat' }),
    ]),
  )
  // a 40 px value allows 28 px (40 / 1.4 = 28.6), the 48 px one 34; the proposal is 29
  const [set] = classifyTemplate(t, widthOf).sets
  assert.equal(set.class, 'A', set.reasons.join('; '))
  assert.equal(set.proposed, 29)
  assert.equal(set.size, 28)
})

test('a text with the label role and no value beside it joins its set and grows with it', () => {
  const t = deck([
    text('l1', 200, 300, 360, 30, 22, 'Water', { role: 'label' }),
    text('v1', 600, 286, 270, 60, 48, '280 mm', { role: 'stat' }),
    text('l2', 200, 400, 360, 30, 22, 'Days', { role: 'label' }),
    text('v2', 600, 386, 270, 60, 48, '85', { role: 'stat' }),
    // the label role, but its value is words
    text('l3', 200, 500, 360, 30, 22, 'Season', { role: 'label' }),
    text('v3', 600, 486, 270, 60, 48, 'Kharif', { role: 'stat' }),
    // a sentence that is a label by role (seven words), and a plain small text of the same style
    text('l4', 200, 600, 520, 30, 22, 'of loans paid back on time', { role: 'stat-label' }),
    text('plain', 200, 700, 360, 30, 22, 'Notes below', { role: 'body' }),
  ])
  const { sets, small } = classifyTemplate(t, widthOf)
  assert.equal(sets.length, 1)
  assert.deepEqual(
    sets[0].members.map((m) => [m.id, !!m.partner]),
    [
      ['l1', true],
      ['l2', true],
      ['l3', false],
      ['l4', false],
    ],
  )
  assert.equal(sets[0].paired, 2)
  assert.equal(sets[0].class, 'A', sets[0].reasons.join('; '))
  assert.deepEqual(
    small.map((s) => [s.id, s.why]),
    [['plain', 'no value beside it']],
  )
})

test('a grown box that meets another text makes the whole set B', () => {
  const t = deck([
    text('l1', 200, 300, 360, 30, 22, 'Water', { role: 'label' }),
    text('v1', 600, 286, 270, 60, 48, '280 mm'),
    text('l2', 200, 400, 360, 30, 22, 'Days', { role: 'label' }),
    text('v2', 600, 386, 270, 60, 48, '85'),
    // sits right under the first label: even the smallest growth runs into it
    text('note', 200, 331, 360, 24, 18, 'rain-fed, no irrigation', { role: 'caption' }),
  ])
  const { sets } = classifyTemplate(t, widthOf)
  assert.equal(sets.length, 1)
  assert.equal(sets[0].class, 'B')
  assert.deepEqual(sets[0].reasons, ['grown box meets another element'])
  assert.deepEqual(sets[0].failures[0].detail, 'l1: note')
})

test('members of one set that would grow into each other make the set B', () => {
  // 40 px apart: grown to 26 px the boxes (35 px tall) overlap
  const t = deck([
    text('l1', 200, 300, 360, 30, 22, 'Water', { role: 'label' }),
    text('v1', 600, 286, 270, 60, 48, '280 mm'),
    text('l2', 200, 340, 360, 30, 22, 'Days', { role: 'label' }),
    text('v2', 600, 326, 270, 60, 48, '85'),
  ])
  // without the squeeze the pair fits; with the labels 40 px apart (10 px between boxes) it does
  const { sets } = classifyTemplate(t, widthOf)
  assert.equal(sets[0].class, 'A', sets[0].reasons.join('; '))
  const tight = deck([
    text('l1', 200, 300, 360, 30, 22, 'Water', { role: 'label' }),
    text('v1', 600, 286, 270, 60, 48, '280 mm'),
    text('l2', 200, 330, 360, 30, 22, 'Days', { role: 'label' }),
    text('v2', 600, 316, 270, 60, 48, '85'),
  ])
  const [set] = classifyTemplate(tight, widthOf).sets
  assert.equal(set.class, 'B')
  assert.deepEqual(set.reasons, ['grown box meets another element'])
})

test('a rule between the label and the value breaks the pairing', () => {
  const t = deck([
    text('l1', 200, 300, 360, 30, 22, 'Water'),
    shape('rule', 580, 290, 4, 60, { deco: 'divider' }),
    text('v1', 600, 286, 270, 60, 48, '280 mm'),
  ])
  const { sets, small } = scanTemplate(t)
  assert.equal(sets.length, 0)
  assert.equal(small[0].why, 'no value beside it')
})

test('text in a chart group, a footnote, a unit and a caption are not labels', () => {
  const t = deck([
    {
      id: 'chart',
      type: 'group',
      role: 'chart',
      x: 100,
      y: 100,
      width: 600,
      height: 300,
      rotation: 0,
      opacity: 1,
      children: [
        text('axis', 0, 0, 200, 30, 20, 'Rainfall'),
        text('top', 220, 0, 200, 60, 48, '12'),
      ],
    },
    text('src', 800, 100, 400, 24, 16, 'Source: Bagru farm survey'),
    text('unit', 800, 300, 80, 30, 22, 'mm'),
    text('big', 900, 290, 200, 60, 48, '280'),
    text('iso', 800, 400, 80, 30, 22, 'DKK', { role: 'label' }),
    text('amount', 900, 390, 200, 60, 48, '390'),
    text('cap', 800, 500, 400, 24, 18, 'The 2026 field', { role: 'caption' }),
    text('big2', 800, 530, 200, 60, 48, '14'),
  ])
  const { sets, small } = scanTemplate(t)
  assert.equal(sets.length, 0)
  const why = Object.fromEntries(small.map((s) => [s.id, s.why]))
  assert.equal(why.axis, 'in a chart, table or picture')
  assert.equal(why.src, 'source or footnote')
  assert.equal(why.unit, 'unit or value')
  assert.equal(why.iso, 'unit or value')
  assert.equal(why.cap, 'role caption')
})

test('a group offsets its children; the sizes are written back inside the group', () => {
  const t = deck([
    {
      id: 'card',
      type: 'group',
      x: 300,
      y: 200,
      width: 900,
      height: 400,
      rotation: 0,
      opacity: 1,
      children: [
        text('l1', 20, 20, 360, 30, 22, 'Water'),
        text('v1', 400, 6, 270, 60, 48, '280 mm'),
        text('l2', 20, 120, 360, 30, 22, 'Days'),
        text('v2', 400, 106, 270, 60, 48, '85'),
      ],
    },
  ])
  const { sets } = classifyTemplate(t, widthOf)
  assert.equal(sets.length, 1)
  assert.equal(sets[0].members[0].box.x, 320)
  assert.equal(sets[0].members[0].box.y, 220)
  const after = applyProposals(t, sets)
  const [l1, , l2] = after.pages[0].elements[0].children
  assert.equal(l1.fontSize, 29)
  assert.equal(l2.fontSize, 29)
  // about its own centre (20 + 15) inside the group, not moved to the value's (6 + 30)
  assert.equal(l1.y + l1.height / 2, 35)
  // the original is untouched
  assert.equal(t.pages[0].elements[0].children[0].fontSize, 22)
})

test('the threshold and the proposal scale with the short side', () => {
  assert.equal(smallThreshold({ width: 1920, height: 1080 }), 28)
  assert.equal(smallThreshold({ width: 1080, height: 1350 }), 28)
  assert.ok(Math.abs(smallThreshold({ width: 816, height: 1056 }) - 21.16) < 0.01)
  assert.ok(Math.abs(smallThreshold({ width: 390, height: 844 }) - 10.11) < 0.01)
  const slide = { width: 1920, height: 1080 }
  assert.equal(proposedSize(slide, 22), 29)
  assert.equal(proposedSize(slide, 12), 28)
  assert.equal(proposedSize({ width: 816, height: 1056 }, 11), 21)
})

test('websites and mobile apps use the web scale: 14 and 13 px, whatever the page size', () => {
  const site = { category: 'website', width: 1440, height: 900 }
  const app = { category: 'mobile-app', width: 390, height: 844 }
  assert.equal(smallThreshold(site), 14)
  assert.equal(smallThreshold(app), 13)
  // a page that is taller than wide changes nothing: CSS px, not a share of the page
  assert.equal(smallThreshold({ ...site, height: 9000 }), 14)
  // the proposal is the least that meets the rule, never a share of the current size
  assert.equal(proposedSize(site, 10), 14)
  assert.equal(proposedSize(site, 13), 14)
  assert.equal(proposedSize(app, 11), 13)
})

test('a website label under 14 px beside a big value is a set that takes 14 px, the value 1.4 times', () => {
  const site = (labelSize, valueSize) => ({
    id: 'website-fixture-g1',
    category: 'website',
    width: 1440,
    height: 900,
    pages: [
      {
        id: 'home',
        elements: [0, 1, 2].flatMap((i) => [
          text(`v${i}`, 100 + i * 400, 300, 300, 80, valueSize, ['12k', '3.4%', '280'][i]),
          text(
            `l${i}`,
            100 + i * 400,
            390,
            300,
            20,
            labelSize,
            ['Visitors', 'Conversion', 'Days'][i],
          ),
        ]),
      },
    ],
  })
  const [set] = classifyTemplate(site(12, 48), widthOf).sets
  assert.equal(set.class, 'A', set.reasons.join('; '))
  assert.equal(set.size, 14)
  assert.equal(set.members.length, 3)
  // a label already at 14 px is not small; a value under 1.4 times 14 px (19.6) holds the set back
  assert.equal(classifyTemplate(site(14, 48), widthOf).sets.length, 0)
  // a 10 px label beside a 19 px value: 14 px would leave the value under 1.4 times it
  const [close] = classifyTemplate(site(10, 19), widthOf).sets
  assert.equal(close.class, 'B')
  assert.deepEqual(close.reasons, ['value too close in size'])
})

test('what counts as a short value', () => {
  for (const v of [
    '280 mm',
    '78',
    '9.5 q',
    '₹0',
    '₹1,150',
    '12%',
    'Q3',
    '3天',
    '4.8 kWh',
    '1 year',
  ])
    assert.ok(isValueText(v), v)
  for (const v of [
    'Water',
    'Day 12',
    'Step 1',
    '',
    '12 345 678 901 234',
    'No. 5 of the series',
    '01 / Agenda',
  ])
    assert.ok(!isValueText(v), v)
})

test('the edits name the font size, height and y of each member, and write into the file text', () => {
  const t = deck([
    {
      id: 'card',
      type: 'group',
      x: 300,
      y: 200,
      width: 900,
      height: 400,
      rotation: 0,
      opacity: 1,
      children: [
        text('l1', 20, 20, 360, 30, 22, 'Water'),
        text('v1', 400, 6, 270, 60, 48, '280 mm'),
        text('l2', 20, 120, 360, 30, 22, 'Days'),
        text('v2', 400, 106, 270, 60, 48, '85'),
      ],
    },
  ])
  const { sets } = classifyTemplate(t, widthOf)
  const edits = proposalEdits(sets)
  assert.equal(edits.length, 6)
  assert.deepEqual(edits[0].path, ['pages', 0, 'elements', 0, 'children', 0, 'fontSize'])
  assert.equal(edits[0].value, 29)
  // the file text: only those scalars change, whatever the layout of the rest
  const file = JSON.stringify(t, null, 2).replace('"rotation": 0,', '"rotation":   0 ,')
  const written = setScalarsAt(file, edits)
  assert.deepEqual(JSON.parse(written), applyProposals(t, sets))
  assert.ok(written.includes('"rotation":   0 ,'))
  assert.equal(written.split('\n').length, file.split('\n').length)
})

test('a label under its value, with a neighbouring column value in reach, stays where it is', () => {
  // first-vote-ink-mark: the unit sits inside its number's tall box; the number of the next column
  // is the nearer in a row, and centring on it would lift the label by 30 px
  const t = deck(
    [0, 1, 2].flatMap((i) => [
      text(`n${i}`, 48 + i * 243, 818, 218, 94, 64, ['2.1', '18', '7'][i], { role: 'stat' }),
      text(`u${i}`, 48 + i * 243, 884, 218, 26, 18, ['crore', 'years', 'seconds'][i], {
        role: 'stat-label',
      }),
    ]),
    { width: 800, height: 2000 },
  )
  const { sets } = classifyTemplate(t, widthOf)
  assert.equal(sets.length, 1)
  const after = applyProposals(t, sets)
  for (const [i, u] of after.pages[0].elements.filter((e) => e.id.startsWith('u')).entries()) {
    assert.equal(u.y + u.height / 2, 897, `u${i} keeps its centre`)
    assert.ok(u.fontSize > 18)
  }
})

test('the validator warns about a small label beside its value unless the accepted list names it', () => {
  const t = row(['Water', 'Days', 'Yield'])
  // 22 px labels beside 48 px values on a 1920 x 1080 slide: 28 px are the least
  const notes = labelSizeNotes(t)
  assert.equal(notes.length, 1)
  assert.match(
    notes[0],
    /^label-size: page 1: 3 labels at 22 px \(l1, l2, l3\) beside a value of 48 px/,
  )
  assert.match(notes[0], /at least 28 px/)
  assert.match(notes[0], /label-sizes\.mjs floor --out \S+ --ids presentation-fixture-g1\)$/)
  // listed by template, page, size and style: no warning; another size or style still warns
  const listed = (size, style = 'Mukta|400|#222222') => [
    { template: t.id, page: 1, size, style, reason: 'would break the layout' },
  ]
  assert.deepEqual(labelSizeNotes(t, listed(22)), [])
  assert.equal(labelSizeNotes(t, listed(20)).length, 1)
  assert.equal(labelSizeNotes(t, listed(22, 'Mukta|700|#222222')).length, 1)
  // the web is left alone
  assert.deepEqual(labelSizeNotes({ ...t, category: 'website' }), [])
  assert.deepEqual(labelSizeNotes({ ...t, category: 'mobile-app' }), [])
  // a label at the least size, or a text with no value beside it, is fine
  const big = row(['Water', 'Days', 'Yield'], [360, 360, 360], ['280 mm', '78', '14 q'], {
    fontSize: 28,
  })
  assert.deepEqual(labelSizeNotes(big), [])
  assert.deepEqual(labelSizeNotes(deck([text('t', 100, 100, 300, 30, 22, 'Water')])), [])
})

test('a text with the label role pairs with any larger value: a 24 px label beside a 40 px stat warns', () => {
  const t = row(['Water', 'Days'], [360, 360], ['280 mm', '78'], { fontSize: 24 })
  for (const el of t.pages[0].elements) if (el.role === 'stat') el.fontSize = 40
  assert.equal(labelSizeNotes(t).length, 1)
  // the same texts with no label role are not labels: 40 px is under 1.8 times 24
  for (const el of t.pages[0].elements) delete el.role
  assert.deepEqual(labelSizeNotes(t), [])
})

test('a page too broken to scan gives no label warning', () => {
  assert.deepEqual(
    labelSizeNotes({
      category: 'presentation',
      width: 1920,
      height: 1080,
      pages: [{ elements: [null] }],
    }),
    [],
  )
  assert.deepEqual(labelSizeNotes({ category: 'presentation' }), [])
})

test('the floor pass: labels at the floor, values at 1.4 times it, one cluster per shared value style', () => {
  // two rows of label and value (values 36 px), and a stacked pair whose 80 px value is big enough
  const t = deck([
    text('l1', 200, 300, 360, 30, 22, 'Water', { role: 'label' }),
    text('v1', 600, 288, 200, 50, 36, '280 mm', { role: 'stat' }),
    text('l2', 200, 400, 360, 30, 22, 'Days', { role: 'label' }),
    text('v2', 600, 388, 200, 50, 36, '78', { role: 'stat' }),
    text('k1', 1200, 300, 300, 100, 80, '12k', { role: 'stat', color: '#aa0000' }),
    text('s1', 1200, 405, 300, 30, 20, 'Visitors', { role: 'stat-label', color: '#aa0000' }),
  ])
  const clusters = floorPlan(t, scanTemplate(t).sets)
  assert.equal(clusters.length, 2)
  const [rows, stacked] = clusters
  assert.deepEqual(
    [rows.size, rows.valueSize, rows.labels.map((l) => l.id), rows.values.map((v) => v.id)],
    [28, 40, ['l1', 'l2'], ['v1', 'v2']],
  )
  assert.deepEqual(stacked.values, [])
  const after = withEdits(
    t,
    clusters.flatMap((c) => c.edits),
  )
  const el = (id) => after.pages[0].elements.find((e) => e.id === id)
  assert.deepEqual([el('l1').fontSize, el('v1').fontSize, el('s1').fontSize], [28, 40, 28])
  // a row grows about its centre; a label under its value grows down from its top edge
  assert.equal(el('v1').y + el('v1').height / 2, 288 + 25)
  assert.equal(el('s1').y, 405)
  // an A4 page: 21 px labels, 30 px values
  const a4 = { ...t, width: 794, height: 1123 }
  assert.deepEqual(
    floorPlan(a4, scanTemplate(a4).sets).map((c) => [c.size, c.valueSize]),
    [[21, 30]],
  )
})

test('the floor pass grows every value of the shared style and joins the sets that share it', () => {
  // two label styles beside values of one style, and a third figure of that style on its own
  const t = deck([
    text('l1', 200, 300, 360, 30, 22, 'Water', { role: 'label' }),
    text('v1', 600, 288, 200, 50, 36, '280 mm', { role: 'stat' }),
    text('l2', 200, 400, 360, 30, 20, 'Days', { role: 'label', color: '#555555' }),
    text('v2', 600, 388, 200, 50, 36, '78', { role: 'stat' }),
    text('v3', 1400, 800, 200, 50, 36, '14 q', { role: 'stat' }),
    // a word in the figures' style is one of them
    text('v4', 1400, 900, 200, 50, 36, 'Kharif', { role: 'stat' }),
  ])
  const clusters = floorPlan(t, scanTemplate(t).sets)
  assert.equal(clusters.length, 1)
  assert.deepEqual(clusters[0].labels.map((l) => l.id).sort(), ['l1', 'l2'])
  assert.deepEqual(
    clusters[0].values.map((v) => v.id),
    ['v1', 'v2', 'v3', 'v4'],
  )
})

test('the floor pass never grows a label of one set as the value of another', () => {
  // q1 is a 20 px label beside its 30 px value, and the 20 px style of the other set's value
  const t = deck([
    text('l1', 200, 300, 360, 30, 14, 'Water', { role: 'label', color: '#555555' }),
    text('q1', 600, 296, 200, 30, 20, '12 kg', { role: 'label' }),
    text('v1', 900, 290, 200, 50, 30, '280 mm', { role: 'stat' }),
  ])
  const clusters = floorPlan(t, scanTemplate(t).sets)
  const asValue = clusters.flatMap((c) => c.values.map((v) => v.id))
  assert.ok(!asValue.includes('q1'), JSON.stringify(clusters.map((c) => [c.labels, c.values])))
  const paths = clusters.flatMap((c) => c.edits.map((e) => e.path.join('.')))
  assert.equal(new Set(paths).size, paths.length)
  // l1's value is q1, a label: l1's set cannot have both its floor and a 1.4 times value
  assert.match(clusters.find((c) => c.labels[0].id === 'l1')?.conflict ?? '', /q1/)
  assert.equal(clusters.find((c) => c.labels[0].id === 'q1')?.conflict, undefined)
})

test('known texts are labels whatever their role: an earlier pass left them under 1.8 times their value', () => {
  const t = deck([
    text('l1', 200, 300, 360, 30, 24, 'Water', { role: 'body' }),
    text('v1', 600, 288, 200, 50, 36, '280 mm', { role: 'stat' }),
  ])
  assert.deepEqual(scanTemplate(t).sets, [])
  const [set] = scanTemplate(t, { known: new Set(['0#l1']) }).sets
  assert.equal(set.members[0].partner.id, 'v1')
})

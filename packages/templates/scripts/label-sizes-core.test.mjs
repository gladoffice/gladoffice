// SPDX-License-Identifier: MIT
import { test } from 'vitest'
import assert from 'node:assert/strict'
import {
  applyProposals,
  classifyTemplate,
  isValueText,
  proposedSize,
  scanTemplate,
  smallThreshold,
} from './label-sizes-core.mjs'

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

test('Seeds of the Thar page 6: every label beside a value is class A, proposed 29 px', () => {
  const { labels, small } = classifyTemplate(seedsOfTheThar(), widthOf)
  assert.equal(labels.length, 8)
  for (const l of labels) {
    assert.equal(l.class, 'A', `${l.id}: ${l.reasons.join('; ')}`)
    assert.equal(l.size, 22)
    assert.equal(l.proposed, 29)
    assert.equal(l.pairing, 'row')
    assert.ok(l.partner.size === 48)
    assert.ok(l.repeated >= 2)
  }
  assert.deepEqual(labels.map((l) => [l.id, l.partner.id]).slice(0, 2), [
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
  const { labels, small } = classifyTemplate(t, widthOf)
  assert.deepEqual(labels.map((l) => l.id).sort(), ['l1', 'l2'])
  assert.deepEqual(
    small.map((s) => [s.id, s.why]),
    [['k', 'kicker or sentence']],
  )
})

test('stacked: a label under a big number, repeated, with room', () => {
  const t = deck([
    text('v1', 200, 300, 300, 100, 80, '12k'),
    text('l1', 200, 405, 300, 30, 22, 'Visitors'),
    text('v2', 700, 300, 300, 100, 80, '3.4%'),
    text('l2', 700, 405, 300, 30, 22, 'Conversion'),
  ])
  const { labels } = classifyTemplate(t, widthOf)
  assert.equal(labels.length, 2)
  for (const l of labels) {
    assert.equal(l.pairing, 'stack')
    assert.equal(l.class, 'A', l.reasons.join('; '))
  }
  // a label under its number grows downward from the same top edge
  assert.equal(labels[0].grown.y, 405)
  assert.ok(labels[0].grown.h > 30)
})

test('a single pairing is class B: not repeated', () => {
  const t = deck([
    text('l1', 200, 300, 360, 30, 22, 'Water'),
    text('v1', 600, 286, 270, 60, 48, '280 mm'),
  ])
  const { labels } = classifyTemplate(t, widthOf)
  assert.equal(labels.length, 1)
  assert.equal(labels[0].class, 'B')
  assert.deepEqual(labels[0].reasons, ['not repeated'])
})

test('a tight box is class B: no room', () => {
  const t = deck([
    text('l1', 200, 300, 120, 30, 22, 'Days to harvest'),
    text('v1', 340, 286, 200, 60, 48, '78'),
    text('l2', 200, 400, 120, 30, 22, 'Yield per acre'),
    text('v2', 340, 386, 200, 60, 48, '14 q'),
  ])
  const { labels } = classifyTemplate(t, widthOf)
  assert.equal(labels.length, 2)
  for (const l of labels) {
    assert.equal(l.class, 'B')
    assert.deepEqual(l.reasons, ['box too tight'])
  }
})

test('a grown box that meets another text is class B', () => {
  const t = deck([
    text('l1', 200, 300, 360, 30, 22, 'Water'),
    text('v1', 600, 286, 270, 60, 48, '280 mm'),
    text('l2', 200, 400, 360, 30, 22, 'Days'),
    text('v2', 600, 386, 270, 60, 48, '85'),
    // sits right under the first label: the grown box (about 9 px taller) runs into it
    text('note', 200, 331, 360, 24, 18, 'rain-fed, no irrigation'),
  ])
  const { labels } = classifyTemplate(t, widthOf)
  const first = labels.find((l) => l.id === 'l1')
  assert.equal(first.class, 'B')
  assert.deepEqual(first.hits, ['note'])
  assert.equal(labels.find((l) => l.id === 'l2').class, 'A')
})

test('a rule between the label and the value breaks the pairing', () => {
  const t = deck([
    text('l1', 200, 300, 360, 30, 22, 'Water'),
    shape('rule', 580, 290, 4, 60, { deco: 'divider' }),
    text('v1', 600, 286, 270, 60, 48, '280 mm'),
  ])
  const { labels, small } = scanTemplate(t)
  assert.equal(labels.length, 0)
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
    text('iso', 800, 400, 80, 30, 22, 'DKK'),
    text('amount', 900, 390, 200, 60, 48, '390'),
    text('cap', 800, 500, 400, 24, 18, 'The 2026 field', { role: 'caption' }),
    text('big2', 800, 530, 200, 60, 48, '14'),
  ])
  const { labels, small } = scanTemplate(t)
  assert.equal(labels.length, 0)
  const why = Object.fromEntries(small.map((s) => [s.id, s.why]))
  assert.equal(why.axis, 'in a chart, table or picture')
  assert.equal(why.src, 'source or footnote')
  assert.equal(why.unit, 'unit or value')
  assert.equal(why.iso, 'unit or value')
  assert.equal(why.cap, 'role caption')
})

test('a group offsets its children; the proposal is written back in the group', () => {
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
  const { labels } = classifyTemplate(t, widthOf)
  assert.equal(labels.length, 2)
  assert.equal(labels[0].box.x, 320)
  assert.equal(labels[0].box.y, 220)
  const after = applyProposals(
    t,
    labels.filter((l) => l.id === 'l1'),
  )
  const el = after.pages[0].elements[0].children[0]
  assert.equal(el.fontSize, 29)
  // centred on the value's centre (6 + 30) inside the group
  assert.equal(el.y + el.height / 2, 36)
  // the original is untouched, and so is the other label
  assert.equal(t.pages[0].elements[0].children[0].fontSize, 22)
  assert.equal(after.pages[0].elements[0].children[2].fontSize, 22)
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

test('a set of one style with a tight box among roomy ones marks its A labels partial', () => {
  const t = deck([
    text('l1', 200, 300, 360, 30, 22, 'Water'),
    text('v1', 600, 286, 270, 60, 48, '280 mm'),
    text('l2', 200, 400, 360, 30, 22, 'Days'),
    text('v2', 600, 386, 270, 60, 48, '85'),
    text('l3', 200, 500, 100, 30, 22, 'Seed cost per acre'),
    text('v3', 320, 486, 270, 60, 48, '14 q'),
  ])
  const { labels } = classifyTemplate(t, widthOf)
  assert.deepEqual(
    labels.map((l) => [l.id, l.class, l.partial]),
    [
      ['l1', 'A', true],
      ['l2', 'A', true],
      ['l3', 'B', false],
    ],
  )
})

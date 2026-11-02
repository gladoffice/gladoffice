// SPDX-License-Identifier: MIT
import { test } from 'vitest'
import assert from 'node:assert/strict'
import { applyFullWidth, fullWidthFindings } from './fill-full-width-core.mjs'

const column = (padding = { t: 0, r: 0, b: 0, l: 0 }) => ({
  direction: 'column',
  gap: 0,
  padding,
  align: 'start',
  justify: 'start',
})
const section = (id, layout, extra = {}) => ({
  id,
  type: 'group',
  x: 0,
  y: 0,
  width: 1440,
  height: 600,
  layout: { width: 'fixed', height: 'hug', ...layout },
  autoLayout: column(),
  children: [],
  ...extra,
})
const site = (wrapper, children) => ({
  id: 'website-fixture-g1',
  category: 'website',
  width: 1440,
  height: 900,
  pages: [
    {
      id: 'home',
      autoLayout: column(),
      elements: [
        {
          id: 'wrap',
          type: 'group',
          x: 0,
          y: 0,
          width: 1440,
          height: 1200,
          layout: { width: 'fill', height: 'hug' },
          autoLayout: wrapper,
          children,
        },
      ],
    },
  ],
})
// the way templates are stored: one-space indents, some objects on one line
const stored = (t) =>
  JSON.stringify(t, null, 1).replace(/"margin": \{[^}]*\}/g, (m) => m.replace(/\s+/g, ''))

test('a full-width fixed section in an unpadded column becomes fill, nothing else changes', () => {
  const t = site(column(), [
    section('band', { margin: { t: 0, r: 0, b: 0, l: 0 } }),
    section('art', {}, { type: 'image', autoLayout: undefined, children: undefined }),
  ])
  const text = stored(t)
  const findings = fullWidthFindings(t)
  assert.deepEqual(
    findings.map((f) => [f.id, f.action]),
    [
      ['band', 'fill'],
      ['art', 'fill'],
    ],
  )
  const out = applyFullWidth(text, findings)
  const expected = structuredClone(t)
  expected.pages[0].elements[0].children[0].layout.width = 'fill'
  expected.pages[0].elements[0].children[1].layout.width = 'fill'
  assert.equal(out, stored(expected))
})

test('skips a full-width section whose parent pads it', () => {
  const t = site(column({ t: 0, r: 40, b: 0, l: 40 }), [section('band', {})])
  assert.deepEqual(
    fullWidthFindings(t).map((f) => [f.id, f.action, f.reason]),
    [['band', 'skip', 'parent-padded']],
  )
})

test('skips a full-width section with side margins, on the design or at a breakpoint', () => {
  const t = site(column(), [
    section('band', { margin: { t: 0, r: -20, b: 0, l: 0 } }),
    section('strip', {}, { responsive: { phone: { layout: { margin: { t: 0, r: 0, b: 0, l: 20 } } } } }),
  ])
  assert.deepEqual(
    fullWidthFindings(t).map((f) => [f.id, f.action, f.reason]),
    [
      ['band', 'skip', 'margins'],
      ['strip', 'skip', 'phone-margins'],
    ],
  )
})

test('skips a full-width child of a row', () => {
  const t = site({ ...column(), direction: 'row' }, [section('band', {})])
  assert.equal(fullWidthFindings(t)[0].reason, 'parent-row')
})

test('an app keeps its tablet layout: the tablet override says fixed', () => {
  const t = {
    id: 'mobile-app-fixture-g2',
    category: 'mobile-app',
    width: 390,
    height: 844,
    pages: [
      {
        id: 'home',
        autoLayout: column(),
        elements: [
          { ...section('card', {}), width: 390 },
          {
            ...section('list', {}, { responsive: { tablet: { layout: { minHeight: 0 } } } }),
            width: 390,
          },
          { ...section('menu', {}, { responsive: { tablet: { layout: { width: 'fill' } } } }), width: 390 },
        ],
      },
    ],
  }
  const findings = fullWidthFindings(t)
  assert.deepEqual(
    findings.map((f) => [f.id, f.action, f.pin]),
    [
      ['card', 'fill', 'tablet'],
      ['list', 'fill', 'tablet'],
      ['menu', 'fill', undefined],
    ],
  )
  const out = JSON.parse(applyFullWidth(stored(t), findings))
  const [card, list, menu] = out.pages[0].elements
  assert.deepEqual([card.layout.width, card.responsive], ['fill', { tablet: { layout: { width: 'fixed' } } }])
  assert.deepEqual([list.layout.width, list.responsive.tablet.layout], ['fill', { minHeight: 0, width: 'fixed' }])
  assert.deepEqual([menu.layout.width, menu.responsive.tablet.layout], ['fill', { width: 'fill' }])
})

test('is idempotent: a second run finds nothing and changes nothing', () => {
  const t = site(column(), [section('band', {})])
  const once = applyFullWidth(stored(t), fullWidthFindings(t))
  const again = fullWidthFindings(JSON.parse(once))
  assert.deepEqual(again, [])
  assert.equal(applyFullWidth(once, again), once)
})

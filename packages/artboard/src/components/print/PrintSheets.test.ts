// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Printed sheets (docs/spec/editors.md, Print).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { PRINT_DEFAULTS } from '../../export/print'
import { createDocument, createPage } from '../../utils/factory'
import PrintSheets from './PrintSheets.svelte'

afterEach(() => document.body.replaceChildren())

it('the print preview numbers a sheet by its place, not 1', () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [createPage(), createPage(), createPage()]
  const target = document.body.appendChild(document.createElement('div'))
  // the preview shows the third notes page alone
  const app = mount(PrintSheets, {
    target,
    props: { doc, options: { ...PRINT_DEFAULTS, layout: 'notes' }, sheets: [[2]], first: 2 },
  })
  flushSync()
  expect(target.querySelector('[data-print-sheet]')?.getAttribute('data-print-sheet')).toBe('3')
  expect(target.querySelector('.print-number')?.textContent).toBe('3')
  void unmount(app)
})

it("a notes page shows its slide above that slide's speaker notes, one slide per sheet", () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [
    { ...createPage(), notes: 'Welcome everyone' },
    { ...createPage(), notes: 'Show the numbers' },
  ]
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(PrintSheets, {
    target,
    props: { doc, options: { ...PRINT_DEFAULTS, layout: 'notes' }, sheets: [[0], [1]] },
  })
  flushSync()
  const sheets = [...target.querySelectorAll('[data-print-sheet]')]
  expect(sheets.map((s) => s.getAttribute('data-print-layout'))).toEqual(['notes', 'notes'])
  expect(
    sheets.map((s) => s.querySelector('[data-print-slide]')?.getAttribute('data-print-slide')),
  ).toEqual(['1', '2'])
  expect(sheets.map((s) => s.querySelector('[data-print-notes]')?.textContent?.trim())).toEqual([
    'Welcome everyone',
    'Show the numbers',
  ])
  // the slide sits above its notes
  const first = sheets[0]!
  const order = [...first.querySelectorAll('.print-notes-slide, [data-print-notes]')].map((n) =>
    n.hasAttribute('data-print-notes') ? 'notes' : 'slide',
  )
  expect(order).toEqual(['slide', 'notes'])
  void unmount(app)
})

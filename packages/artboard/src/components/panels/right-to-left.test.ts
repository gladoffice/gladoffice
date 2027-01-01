// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/shell.md, UI consistency, Right to left: whose direction an arrow follows.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { applyDesignOps } from '../../agent/design-ops'
import { editor, findElement } from '../../store/editorStore.svelte'
import type { GroupElement, TableElement } from '../../types'
import { createDocument, createShape, createText } from '../../utils/factory'
import { createTable } from '../../utils/table'
import { loadLazyParts } from '../lazy-parts'
import LayoutPanel from '../responsive/LayoutPanel.svelte'
import { preview } from '../responsive/preview.svelte'
import ContextToolbar from '../toolbar/ContextToolbar.svelte'
import LayersPanel from './LayersPanel.svelte'

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {}
  return loadLazyParts()
}, 120_000)
afterEach(() => {
  preview.reset()
  document.body.replaceChildren()
})

const group = (id: string, more: Partial<GroupElement> = {}): GroupElement => ({
  id,
  type: 'group',
  x: 0,
  y: 0,
  width: 500,
  height: 100,
  rotation: 0,
  opacity: 1,
  children: [createShape({ id: 'a' }), createShape({ id: 'b' })],
  ...more,
})
/** the direction `:dir()` gives the icon of this command */
const side = (command: string) =>
  [...document.querySelectorAll('[data-command]')]
    .find((e) => e.getAttribute('data-command') === command)!
    .closest<HTMLElement>('[dir]')?.dir

it('a closed group opens with the key its chevron points to', async () => {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = [group('g')]
  editor.loadDoc(doc)
  render(LayersPanel)
  const row = document.querySelector<HTMLElement>('[data-layer-id="g"]')!
  const open = () => row.getAttribute('aria-expanded')
  row.style.direction = 'rtl'
  await fireEvent.keyDown(row, { key: 'ArrowRight' })
  expect(open()).toBe('false')
  await fireEvent.keyDown(row, { key: 'ArrowLeft' })
  expect(open()).toBe('true')
  await fireEvent.keyDown(row, { key: 'ArrowRight' })
  expect(open()).toBe('false')
})

it('an arrow about the document follows the document, whatever the interface', () => {
  for (const [words, dir] of [
    ['An English page about our office and the people in it', 'ltr'],
    ['صفحة عربية عن مكتبنا وعن الناس الذين يعملون فيه', 'rtl'],
  ] as const) {
    const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
    const padding = { t: 0, r: 0, b: 0, l: 0 }
    doc.pages[0]!.elements = [
      createText({
        id: 'text',
        text: words,
        paragraphs: [{ runs: [{ text: words }], ...(dir === 'rtl' ? { rtl: true } : {}) }],
      }),
      group('g', {
        autoLayout: { direction: 'row', gap: 10, padding, align: 'start', justify: 'start' },
      }),
    ]
    editor.loadDoc(doc)
    preview.set(768)
    const layout = render(LayoutPanel, { el: findElement(editor.page, 'a')! })
    expect(side('responsive.layout.Move earlier')).toBe(dir)
    layout.unmount()
    preview.reset()
    editor.select(['text'])
    const bar = render(ContextToolbar)
    flushSync()
    expect(side('toolbar.text.Increase list level')).toBe(dir)
    bar.unmount()
  }
})

it('the merge-right op joins the cell the toolbar joins in a right-to-left table', () => {
  const doc = createDocument({ width: 800, height: 600 })
  const table = { ...createTable({ rows: 1, cols: 3, width: 300, height: 50 }), rtl: true }
  doc.pages[0]!.elements = [table]
  const out = applyDesignOps(doc, [
    { op: 'tableMerge', id: table.id, kind: 'merge-right', row: 0, col: 1 },
  ])
  if ('failure' in out) throw new Error(JSON.stringify(out.failure))
  const cells = (out.doc.pages[0]!.elements[0] as TableElement).rows[0]!.cells
  expect(cells.map((c) => c.colSpan ?? 1)).toEqual([2, 1, 1])
})

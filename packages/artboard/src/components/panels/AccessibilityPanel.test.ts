// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Check accessibility (docs/spec/document-accessibility.md, Part D), measured with the estimate.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { critiqueDesign, estimateLayouter } from '../../agent/critic'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument, ImageElement } from '../../types'
import { createDocument, createImage, createText } from '../../utils/factory'
import { createTable } from '../../utils/table'
import AccessibilityPanel from './AccessibilityPanel.svelte'

vi.mock('../../agent/design-check', () => ({
  critiqueInApp: async (doc: ArtboardDocument, pages: number[]) => ({
    issues: critiqueDesign(doc, { layouter: estimateLayouter, pages }),
  }),
}))

let app: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (app) void unmount(app)
  app = undefined
  document.body.replaceChildren()
})

it('Check accessibility lists the findings, a press selects the place, and each mend is one undo step', async () => {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  const table = { ...createTable({ rows: 2, cols: 2, y: 600 }), id: 'table', firstRow: false }
  delete table.look
  table.rows[0]!.cells[1]!.text = 'Output'
  table.rows[1]!.cells[1]!.text = '412'
  doc.pages[0]!.elements = [
    createImage({ id: 'photo', src: 'data:image/png;base64,AA==', name: 'Lake' }),
    table,
    createText({ id: 'pale', text: 'Pale', color: '#dddddd', x: 1200, y: 200, width: 300 }),
  ]
  editor.loadDoc(doc)
  const target = document.body.appendChild(document.createElement('div'))
  app = mount(AccessibilityPanel, { target })
  const rules = () =>
    [...target.querySelectorAll<HTMLElement>('[data-rule]')].map((el) => el.dataset.rule)
  const settled = (expected: string[]) =>
    vi.waitFor(() => {
      flushSync()
      expect(rules()).toEqual(expected)
    })
  await settled(['no_slide_title', 'missing_alt_text', 'table_header', 'low_contrast'])
  const press = (rule: string, label: string) =>
    [...target.querySelectorAll<HTMLButtonElement>(`[data-rule="${rule}"] button`)]
      .find((button) => button.textContent!.trim() === label)!
      .click()
  press('missing_alt_text', 'Slide 1: Lake')
  expect(editor.selection).toEqual(['photo'])

  const steps = editor.past.length
  target.querySelector<HTMLInputElement>('input[name="text"]')!.value = 'The lake in spring'
  press('missing_alt_text', 'Save')
  const alt = () => (editor.doc.pages[0]!.elements[0] as ImageElement).alt
  expect(alt()).toBe('The lake in spring')
  expect(editor.past.length).toBe(steps + 1)
  press('table_header', 'Header row')
  await settled(['no_slide_title', 'low_contrast'])
  editor.undo()
  editor.undo()
  expect(alt()).toBeUndefined()
  await settled(['no_slide_title', 'missing_alt_text', 'table_header', 'low_contrast'])
  press('missing_alt_text', 'Decorative')
  expect(alt()).toBe('')
})

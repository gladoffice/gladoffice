// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Check design (docs/spec/editors/design-editing.md, Check design), measured with the estimate.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { estimateLayouter } from '../../agent/critic'
import { applyFix, critiqueWithFixes } from '../../agent/design-fix'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument } from '../../types'
import { createDocument, createPage, createText } from '../../utils/factory'
import CheckPanel from './CheckPanel.svelte'

const { checked } = vi.hoisted(() => ({ checked: [] as number[] }))
vi.mock('../../agent/design-check', () => ({
  critiqueInApp: async (doc: ArtboardDocument, pages: number[]) => {
    checked.push(...pages)
    return { issues: critiqueWithFixes(doc, { layouter: estimateLayouter, pages }) }
  },
}))

let app: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (app) void unmount(app)
  app = undefined
  checked.length = 0
  document.body.replaceChildren()
})

/** a deck of two slides, the second with a text off the page */
async function open() {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  const text = { fontSize: 40, color: '#111111', width: 300, y: 100 }
  doc.pages[0]!.elements = [createText({ ...text, id: 'good', text: 'Fine', x: 100 })]
  doc.pages.push(createPage('#ffffff'))
  doc.pages[1]!.elements = [createText({ ...text, id: 'out', text: 'Results', x: 1850 })]
  editor.loadDoc(doc)
  const target = document.body.appendChild(document.createElement('div'))
  app = mount(CheckPanel, { target })
  await settled(target)
  return target
}
const settled = (target: HTMLElement) =>
  vi.waitFor(() => {
    flushSync()
    expect(target.querySelector('[data-check-panel]')!.getAttribute('aria-busy')).toBe('false')
  })

it('Check design lists the findings and a press selects the element', async () => {
  const target = await open()
  const rows = [...target.querySelectorAll<HTMLElement>('[data-check]')]
  expect(rows.map((row) => row.dataset.check)).toEqual(['off-page'])
  expect(target.textContent).toContain('Slide 2')
  expect(rows[0]!.textContent).toContain('Text runs off the page')
  rows[0]!.querySelector<HTMLButtonElement>('.finding')!.click()
  expect(editor.pageIndex).toBe(1)
  expect(editor.selection).toEqual(['out'])
})

it('a finding says whether it is an error or a warning, and Fix says what it fixes', async () => {
  const target = await open()
  const finding = target.querySelector('.finding')!
  const { severity } = critiqueWithFixes(editor.doc, { layouter: estimateLayouter, pages: [1] })[0]!
  expect(finding.textContent).toMatch(severity === 'error' ? /Error$/ : /Warning$/)
  expect(target.querySelector('.fix')!.getAttribute('aria-describedby')).toBe(finding.id)
  expect(finding.id).not.toBe('')
})

it('Fix is one undo step and the finding goes', async () => {
  const target = await open()
  const steps = editor.past.length
  target.querySelector<HTMLButtonElement>('.fix')!.click()
  expect(editor.past.length).toBe(steps + 1)
  await settled(target)
  expect(target.querySelector('[data-check]')).toBeNull()
  expect(target.textContent).toContain('No problems found')
  editor.undo()
  expect(editor.doc.pages[1]!.elements[0]!.x).toBe(1850)
})

it('another page size checks every page again', async () => {
  const target = await open()
  // wider, the pages kept as they are: the text is on the page now
  editor.replaceDocument({ ...editor.doc, width: 2400 })
  await settled(target)
  expect(checked).toEqual([0, 1, 0, 1])
  expect(target.querySelector('[data-check]')).toBeNull()
})

it('an edit checks only its page again', async () => {
  const target = await open()
  expect(checked).toEqual([0, 1])
  editor.setPageIndex(0)
  editor.replaceDocument(applyFix(editor.doc, 0, [{ op: 'move', id: 'good', dx: 40 }])!)
  await settled(target)
  expect(checked).toEqual([0, 1, 0])
})

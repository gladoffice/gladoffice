// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Insert › Header & Footer (docs/spec/editors.md, Header and Footer): Apply puts the boxes
// on the current slide, Apply to All on every slide (but the title, when asked).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { builtinLayouts, layoutElements } from '../../layouts/layouts'
import { editor } from '../../store/editorStore.svelte'
import type { Page, TextElement } from '../../types'
import { createDocument, createPage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import HeaderFooterDialog from './HeaderFooterDialog.svelte'

let app: ReturnType<typeof mount>

beforeEach(() => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  const title = createPage()
  title.layout = 'title-slide'
  title.elements = layoutElements(builtinLayouts(1920, 1080).find((l) => l.id === 'title-slide')!)
  doc.pages = [title, createPage(), createPage()]
  editor.loadDoc(doc)
  editor.setPageIndex(1)
  ui.dialog = 'footer'
  app = mount(HeaderFooterDialog, {
    target: document.body.appendChild(document.createElement('div')),
  })
  flushSync()
})
afterEach(() => {
  void unmount(app)
  ui.dialog = null
  document.body.replaceChildren()
})

const footers = (p: Page) =>
  (p.elements.filter((e) => e.type === 'text' && (e as TextElement).footer) as TextElement[]).map(
    (e) => [e.footer, e.text],
  )
const toggle = (label: string) => {
  document.body.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${label}"]`)!.click()
  flushSync()
}
const type = (sel: string, value: string) => {
  const input = document.body.querySelector<HTMLInputElement>(sel)!
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
const press = (label: string) => {
  ;[...document.body.querySelectorAll<HTMLButtonElement>('[data-header-footer] button')]
    .find((b) => b.textContent!.trim() === label)!
    .click()
  flushSync()
}

describe('the Header & Footer dialog', () => {
  it('Apply puts a fixed date, the number and the footer on the current slide only', () => {
    toggle('Date and time')
    document.body.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1]!.click()
    flushSync()
    type('input[aria-label="Fixed"]', '1 May 2026')
    toggle('Slide number')
    toggle('Footer')
    type('[data-footer-text]', 'Board meeting')
    press('Apply')
    expect(ui.dialog).toBeNull()
    const [title, current, other] = editor.doc.pages
    expect(footers(current!)).toEqual([
      ['date', '1 May 2026'],
      ['text', 'Board meeting'],
      ['number', '#'],
    ])
    expect(footers(title!)).toEqual([])
    expect(footers(other!)).toEqual([])
    // one undo step
    editor.undo()
    expect(footers(editor.doc.pages[1]!)).toEqual([])
  })

  it("Apply to All puts the footer on every slide but the title with Don't show on title slide", () => {
    toggle('Footer')
    type('[data-footer-text]', 'Confidential')
    toggle("Don't show on title slide")
    press('Apply to All')
    const [title, a, b] = editor.doc.pages
    expect(footers(title!)).toEqual([])
    expect(footers(a!)).toEqual([['text', 'Confidential']])
    expect(footers(b!)).toEqual([['text', 'Confidential']])
  })

  it('opening it again starts from what the slide shows, and switching all off removes the boxes', () => {
    toggle('Footer')
    type('[data-footer-text]', 'Draft')
    toggle('Slide number')
    press('Apply to All')
    ui.dialog = 'footer'
    flushSync()
    expect(document.body.querySelector<HTMLInputElement>('[data-footer-text]')!.value).toBe('Draft')
    toggle('Slide number')
    toggle('Footer')
    press('Apply to All')
    expect(editor.doc.pages.map(footers)).toEqual([[], [], []])
  })
})

// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Print dialog's options as printed (docs/spec/editors.md, Print): what the preview
// shows and what the sheets handed to the browser's print hold, colour mode, frames, the
// range, the layout, the paper and its orientation, and paging through the preview.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { PRINT_DEFAULTS, sheetSize } from '../../export/print'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage, createText } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import PrintDialog from './PrintDialog.svelte'

/** what the browser was asked to print: each sheet of the print root */
interface Printed {
  filter: string
  sheets: { n: string; layout: string; width: string; slides: string[]; framed: number }[]
}
const printed: Printed[] = []

const sheetsIn = (root: ParentNode) =>
  [...root.querySelectorAll<HTMLElement>('.print-sheet')].map((s) => ({
    n: s.dataset.printSheet!,
    layout: s.dataset.printLayout!,
    width: s.style.width,
    slides: [...s.querySelectorAll<HTMLElement>('[data-print-slide]')].map(
      (e) => e.dataset.printSlide!,
    ),
    framed: s.querySelectorAll('.print-frame').length,
  }))

beforeAll(() => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve() }),
  })
})
beforeEach(() => {
  printed.length = 0
  vi.spyOn(window, 'print').mockImplementation(() => {
    const root = document.querySelector<HTMLElement>('[data-print-root]')!
    printed.push({
      filter: root.querySelector<HTMLElement>('.print-sheets')!.style.filter,
      sheets: sheetsIn(root),
    })
    window.dispatchEvent(new Event('afterprint'))
  })
  // a deck of three slides, the second in view; the paper of the default region
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = ['One', 'Two', 'Three'].map((title) => {
    const page = createPage('#ffffff')
    page.elements = [createText({ text: title, placeholder: 'title' })]
    page.notes = `Notes of ${title}`
    return page
  })
  editor.loadDoc(doc)
  editor.setPageIndex(1)
})
afterEach(() => {
  ui.dialog = null
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

async function openPrint() {
  ui.dialog = 'print'
  const pane = render(PrintDialog)
  flushSync()
  await tick()
  /** a control by its coverage id, `dialog.print.<name>` (docs/testing/coverage.md) */
  const button = (name: string) => {
    const found = document.querySelector<HTMLButtonElement>(
      `dialog [data-command="dialog.print.${name}"]`,
    )
    if (!found) throw new Error(`no control dialog.print.${name}`)
    return found
  }
  const press = async (name: string) => {
    await fireEvent.click(button(name))
    await tick()
  }
  const preview = () => document.querySelector<HTMLElement>('[data-print-preview]')!
  const print = async () => {
    const before = printed.length
    await fireEvent.click(button('Print'))
    await vi.waitFor(() => expect(printed.length).toBe(before + 1))
    await vi.waitFor(() => expect(ui.dialog).toBe(null))
    return printed.at(-1)!
  }
  return { pane, button, press, preview, print }
}

it('Color, Grayscale and Black and white set the preview and the printed sheets', async () => {
  const filters: [string, string][] = []
  for (const mode of ['Grayscale', 'Black and white', 'Color']) {
    const { pane, press, preview, print, button } = await openPrint()
    await press(mode)
    expect(button(mode).getAttribute('aria-pressed')).toBe('true')
    const shown = preview().querySelector<HTMLElement>('.print-sheets')!.style.filter
    filters.push([shown, (await print()).filter])
    pane.unmount()
  }
  expect(filters).toEqual([
    ['grayscale(1)', 'grayscale(1)'],
    ['grayscale(1) contrast(100)', 'grayscale(1) contrast(100)'],
    ['', ''],
  ])
})

it('Frame slides outlines every printed slide', async () => {
  const { press, preview, print, button } = await openPrint()
  expect(preview().querySelectorAll('.print-frame')).toHaveLength(0)
  await press('Frame slides')
  expect(button('Frame slides').getAttribute('aria-checked')).toBe('true')
  expect(preview().querySelectorAll('.print-frame')).toHaveLength(1)
  const out = await print()
  expect(out.sheets.map((s) => s.framed)).toEqual([1, 1, 1])
})

it('Current prints the slide in view alone, All every slide', async () => {
  let open = await openPrint()
  await open.press('Current')
  expect(document.querySelector('[data-print-count]')?.textContent?.trim()).toBe('Page 1 of 1')
  expect((await open.print()).sheets.map((s) => s.slides)).toEqual([['2']])
  open.pane.unmount()

  open = await openPrint()
  // each opening starts again on All; Current then All is All
  await open.press('Current')
  await open.press('All')
  expect(open.button('All').getAttribute('aria-pressed')).toBe('true')
  expect((await open.print()).sheets.map((s) => s.slides)).toEqual([['1'], ['2'], ['3']])
})

it('Full page after Notes pages prints the slides at their own size', async () => {
  const { press, print } = await openPrint()
  await press('Notes pages')
  expect(document.querySelector('[data-print-notes]')?.textContent).toContain('Notes of One')
  await press('Full page')
  expect(document.querySelector('[data-print-notes]')).toBeNull()
  const out = await print()
  // a slide a sheet, the sheet the slide's own size (13.333 in wide), not the notes' paper
  const slide = `${sheetSize(editor.doc, PRINT_DEFAULTS).width * 96}px`
  expect(slide).toBe('1279.968px')
  expect(out.sheets.map((s) => [s.layout, s.width])).toEqual([
    ['slides', slide],
    ['slides', slide],
    ['slides', slide],
  ])
})

it('Letter, A4, Portrait and Landscape size the printed paper', async () => {
  const widthOf = async (choices: string[]) => {
    const { pane, press, print } = await openPrint()
    await press('Handouts')
    for (const choice of choices) await press(choice)
    const out = await print()
    pane.unmount()
    return out.sheets.map((s) => s.width)
  }
  // handouts of six: one sheet; Letter 8.5 × 11 in, A4 8.268 × 11.693 in
  expect(await widthOf(['Letter', 'Portrait'])).toEqual(['816px'])
  expect(await widthOf(['Letter', 'Landscape'])).toEqual(['1056px'])
  expect(await widthOf(['A4', 'Landscape'])).toEqual([`${11.693 * 96}px`])
  expect(await widthOf(['A4', 'Portrait'])).toEqual([`${8.268 * 96}px`])
})

it('Next page and Previous page step through the preview', async () => {
  const { press, preview, button } = await openPrint()
  const at = () => [
    document.querySelector('[data-print-count]')?.textContent?.trim(),
    preview().querySelector<HTMLElement>('[data-print-slide]')?.dataset.printSlide,
  ]
  expect(at()).toEqual(['Page 1 of 3', '1'])
  expect(button('Previous page').disabled).toBe(true)
  await press('Next page')
  await press('Next page')
  expect(at()).toEqual(['Page 3 of 3', '3'])
  expect(button('Next page').disabled).toBe(true)
  await press('Previous page')
  expect(at()).toEqual(['Page 2 of 3', '2'])
})

// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Resize and Bulk create as the user drives them (docs/spec/editors.md, Resize; Bulk
// create): the size typed is the size the design gets, and Bulk create's toast Undo takes
// the new pages back.
import { cleanup, fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { encodeText } from '@gladoffice/platform/text-legacy'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { TextElement } from '../../types'
import { createDocument, createShape, createText } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import BulkCreateDialog from './BulkCreateDialog.svelte'
import ResizeDialog from './ResizeDialog.svelte'
import { clearToast, lastToast } from '../../../dev/src/toasts'

const created = vi.hoisted(() => [] as { width: number; height: number; name: string }[])
vi.mock('../config', () => ({
  getEditorConfig: () => ({
    onCreateDocument: async (doc: { width: number; height: number; name: string }) =>
      void created.push({ width: doc.width, height: doc.height, name: doc.name }),
  }),
}))

afterEach(() => {
  ui.dialog = null
  clearToast()
  created.length = 0
  document.body.replaceChildren()
})

/** a control by its coverage id (docs/testing/coverage.md); undefined when not shown */
const button = (id: string) =>
  document.querySelector<HTMLButtonElement>(`[data-command="${id}"]`) ?? undefined
const field = (name: 'W' | 'H') =>
  document.querySelector<HTMLInputElement>(`[data-command="dialog.resize.${name}"]`)!

async function openResize() {
  const doc = createDocument({ width: 1000, height: 500 })
  doc.pages[0]!.elements = [createShape({ id: 's', x: 100, y: 100, width: 200, height: 100 })]
  editor.loadDoc(doc)
  render(ResizeDialog)
  ui.dialog = 'resize'
  flushSync()
  await tick()
}
const type = async (input: HTMLInputElement, value: string) => {
  await fireEvent.input(input, { target: { value } })
  await fireEvent.blur(input)
  await tick()
}

it('W and H typed in Resize this design are the size the design gets', async () => {
  await openResize()
  expect(button('dialog.resize.Resize this design')!.getAttribute('aria-pressed')).toBe('true')
  expect([field('W').value, field('H').value]).toEqual(['1000', '500'])
  await type(field('W'), '1500')
  await type(field('H'), '750')
  await fireEvent.click(button('dialog.resize.Resize')!)
  expect([editor.doc.width, editor.doc.height]).toEqual([1500, 750])
  // Re-lay-out (on by default) scales the content with the page, without stretching it
  expect(editor.doc.pages[0]!.elements[0]).toMatchObject({
    x: 150,
    y: 150,
    width: 300,
    height: 150,
  })
  expect(ui.dialog).toBe(null)
  expect(lastToast()?.text).toBe('Resized')
  // one undo step back
  editor.undo()
  expect([editor.doc.width, editor.doc.height]).toEqual([1000, 500])
})

it('W and H are kept within 50 and 8000 px', async () => {
  await openResize()
  await type(field('W'), '9000')
  await type(field('H'), '10')
  await fireEvent.click(button('dialog.resize.Resize')!)
  expect([editor.doc.width, editor.doc.height]).toEqual([8000, 50])
})

it('Resize scales the page as one drawing, and lays it out again only when asked', async () => {
  const place = async (again: boolean) => {
    await openResize()
    await type(field('W'), '2000')
    if (again) await fireEvent.click(button('dialog.resize.Re-lay-out elements to fit')!)
    await fireEvent.click(button('dialog.resize.Resize')!)
    const { x, y } = editor.doc.pages[0]!.elements[0]!
    cleanup()
    return [x, y]
  }
  // the page twice as wide: the drawing in its middle, or the shape at its own edge
  expect(await place(false)).toEqual([600, 100])
  expect(await place(true)).toEqual([100, 100])
  expect(await place(false)).toEqual([600, 100])
})

it('Resize without scaling keeps the elements where they were', async () => {
  await openResize()
  await type(field('W'), '2000')
  await fireEvent.click(button('dialog.resize.Scale the content to fit')!)
  expect(button('dialog.resize.Re-lay-out elements to fit')).toBeUndefined()
  await fireEvent.click(button('dialog.resize.Resize')!)
  expect(editor.doc.width).toBe(2000)
  expect(editor.doc.pages[0]!.elements[0]).toMatchObject({
    x: 100,
    y: 100,
    width: 200,
    height: 100,
  })
})

it('switching back to Resize this design from copies resizes in place again', async () => {
  await openResize()
  await fireEvent.click(button('dialog.resize.Create resized copies')!)
  expect(button('dialog.resize.Resize')).toBeUndefined()
  await fireEvent.click(button('dialog.resize.Resize this design')!)
  await type(field('W'), '800')
  await fireEvent.click(button('dialog.resize.Resize')!)
  expect(editor.doc.width).toBe(800)
  expect(created).toEqual([])
})

it('Bulk create reads a CSV saved in GBK', async () => {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = [createText({ id: 't', text: 'Hello {{name}} from {{city}}' })]
  editor.loadDoc(doc)
  render(BulkCreateDialog)
  ui.dialog = 'bulk'
  flushSync()
  const bytes = encodeText('name,city\n陈晨,上海\n李雷,北京\n', 'gb18030', false)!
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
  const file = new File([bytes.slice().buffer], 'guests.csv')
  await fireEvent.change(input, { target: { files: [file] } })
  const data = document.querySelector<HTMLTextAreaElement>('[data-command="dialog.bulk.data"]')!
  await vi.waitFor(() => expect(data.value).toContain('陈晨,上海'))
})

it("Bulk create's toast Undo takes the created pages back and restores the original", async () => {
  const doc = createDocument({ width: 800, height: 600 })
  doc.kind = 'deck'
  doc.sections = [{ id: 's', name: 'Guests', start: doc.pages[0]!.id }]
  doc.customShows = [{ id: 'show', name: 'Guest list', pages: [doc.pages[0]!.id] }]
  doc.pages[0]!.elements = [createText({ id: 't', text: 'Hello {{Name}}' })]
  editor.loadDoc(doc)
  render(BulkCreateDialog)
  ui.dialog = 'bulk'
  flushSync()
  const data = document.querySelector<HTMLTextAreaElement>('[data-command="dialog.bulk.data"]')!
  await fireEvent.input(data, { target: { value: 'Name\nAda\nGrace' } })
  await fireEvent.click(button('dialog.bulk.Create pages')!)
  flushSync()
  const texts = () => editor.doc.pages.map((p) => (p.elements[0] as TextElement).text)
  expect(texts()).toEqual(['Hello Ada', 'Hello Grace'])
  expect(editor.doc.sections?.[0]?.start).toBe(editor.doc.pages[0]!.id)
  expect(editor.doc.customShows?.[0]?.pages).toEqual(editor.doc.pages.map((p) => p.id))
  expect(lastToast()?.text).toBe('2 pages created')
  // the toast's Undo (OverlayHost runs a toast's action on its button)
  expect(lastToast()?.action?.label).toBe('Undo')
  lastToast()!.action!.onClick()
  flushSync()
  expect(texts()).toEqual(['Hello {{Name}}'])
})

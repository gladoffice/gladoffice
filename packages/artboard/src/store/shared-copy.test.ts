// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Copies that reach another tab (docs/spec/editors/design-editing.md, Copied elements and
// the clipboard).
import { beforeEach, expect, it, vi } from 'vitest'
import type { CanvasElement } from '../types'
import { createDocument, createImage, createShape, createText } from '../utils/factory'

/** an editor's own modules: what a tab opened now holds */
async function tab(...elements: CanvasElement[]) {
  vi.resetModules()
  const { editor } = await import('./editorStore.svelte')
  const { copiedElements } = await import('./shared-copy')
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = elements
  editor.loadDoc(doc)
  editor.select(elements.map((e) => e.id))
  return { editor, copiedElements, elements: () => editor.doc.pages[0]!.elements }
}

beforeEach(() => sessionStorage.clear())

it('elements paste into a tab opened after the copy, and still once the first is closed', async () => {
  const first = await tab(createShape({ id: 'a' }))
  first.editor.cutSelection()
  const id = first.copiedElements.get()!.id
  expect(first.elements()).toHaveLength(0)
  // closed: it answers no other tab
  vi.stubGlobal('BroadcastChannel', undefined)
  const other = await tab()
  vi.unstubAllGlobals()
  expect(other.editor.paste('other')).toBe(false)
  expect(other.editor.paste(id)).toBe(true)
  expect(other.elements()).toHaveLength(1)
})

it('a copy too large for the session store reaches a tab opened later from the open one', async () => {
  const first = await tab(createText({ id: 't', text: 'x'.repeat(1_000_001) }))
  first.editor.copySelection()
  expect(sessionStorage).toHaveLength(0)
  const other = await tab()
  const id = first.copiedElements.get()!.id
  await vi.waitFor(() => expect(other.copiedElements.get()?.id).toBe(id))
})

it('one editor alone sends its copy to a tab opened later', async () => {
  const first = await tab(createShape({ id: 'a' }))
  const second = await tab()
  first.editor.copySelection()
  await vi.waitFor(() => expect(second.copiedElements.get()).not.toBeNull())
  const sent: unknown[] = []
  const heard = new BroadcastChannel('gladoffice-elements')
  heard.addEventListener('message', ({ data }) => void sent.push(data === 'ask' ? data : 'copy'))
  const third = await tab()
  third.copiedElements.set({ id: 'last', text: '', elements: [] })
  await vi.waitFor(() => expect(first.copiedElements.get()!.id).toBe('last'))
  expect(sent.filter((data) => data === 'copy')).toHaveLength(2)
  heard.close()
})

it('slides copied before the other deck is opened paste there', async () => {
  const first = await tab()
  first.editor.copyPage(0)
  const other = await tab()
  expect(other.editor.pastePages(0)).toBe(true)
  expect(other.editor.doc.pages).toHaveLength(2)
})

it('the parts of the objects on a copied slide reach the other deck, but not a paste before them', async () => {
  const mark = { pptx: { object: true } }
  const first = await tab(createImage({ id: 'o', extensions: mark }), createImage({ id: 'p' }))
  const other = await tab()
  const parts = { pptx: { object: 'parts' } }
  let read!: () => void
  first.editor.slideObjects = () => new Promise((done) => (read = () => done({ o: parts })))
  first.editor.copyPage(0)
  const pasted = () => other.editor.page.elements.map((e) => e.extensions)
  await vi.waitFor(() => {
    other.editor.pastePages(0)
    expect(pasted()).toEqual([mark, undefined])
  })
  read()
  await vi.waitFor(() => {
    other.editor.pastePages(0)
    expect(pasted()).toEqual([parts, undefined])
  })
  // its own deck copies the slide in the file, unless it was cut
  first.editor.pastePages(0)
  expect(first.editor.page.elements[0]!.extensions).toEqual(mark)
  first.editor.deletePages([0])
  first.editor.pastePages(0)
  expect(first.editor.page.elements[0]!.extensions).toEqual(parts)
  // the next copy has none of them, and slides without an object ask for none
  const ask = vi.fn(async () => ({}))
  other.editor.slideObjects = ask
  other.editor.setPageIndex(0)
  other.editor.copyPage(0)
  expect(ask).not.toHaveBeenCalled()
})

it('elements copied after slides are the last copy, in every tab', async () => {
  const first = await tab()
  const other = await tab(createShape({ id: 'a' }))
  first.editor.copyPage(0)
  await vi.waitFor(() => expect(other.editor.pastePages(0)).toBe(true))
  other.editor.setPageIndex(0)
  // nothing selected: nothing is copied, the slides stay
  other.editor.copySelection()
  expect(other.editor.pastePages(0)).toBe(true)
  other.editor.setPageIndex(0)
  other.editor.select(['a'])
  other.editor.copySelection()
  expect(other.editor.pastePages(0)).toBe(false)
  await vi.waitFor(() => expect(first.editor.pastePages(0)).toBe(false))
  expect(sessionStorage.getItem('gladoffice-slides')).toBeNull()
  first.editor.copyPage(0)
  expect(first.editor.pastePages(0)).toBe(true)
})

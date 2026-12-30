// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Copy, cut and paste on the canvas through the real listeners
// (docs/spec/editors/design-editing.md, Copied elements and the clipboard).
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearToast, lastToast } from '../../../dev/src/toasts'
import { editor } from '../../store/editorStore.svelte'
import { createImage, createShape, createText } from '../../utils/factory'
import { closeEditor, elements, openEditor, stubBrowser } from '../test-editor'
import { pageItems } from './contextMenu'

const MARK = 'application/x-gladoffice-elements'
const box = (id: string) => createShape({ id, x: 0, y: 0, width: 100, height: 100 })
const texts = () => elements().flatMap((e) => (e.type === 'text' ? e.text : []))

function clip(type: string, data: Record<string, string> = {}) {
  const e = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(e, 'clipboardData', {
    value: {
      getData: (t: string) => data[t] ?? '',
      setData: (t: string, v: string) => (data[t] = v),
      get types() {
        return Object.keys(data)
      },
      items: [],
    },
  })
  document.body.dispatchEvent(e)
  flushSync()
  return data
}
function copy(...ids: string[]) {
  editor.select(ids)
  editor.copySelection()
  return clip('copy')
}
const menuPaste = () => {
  const item = pageItems().find((i) => typeof i === 'object' && 'label' in i && i.label === 'Paste')
  ;(item as { onClick(): void }).onClick()
}
const systemClipboard = (clipboard: unknown) =>
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard })

beforeAll(stubBrowser)
beforeEach(() => {
  sessionStorage.clear()
  clearToast()
})
afterEach(() => {
  closeEditor()
  systemClipboard(undefined)
  vi.unstubAllGlobals()
})

describe('Copied elements and the clipboard', () => {
  it('Paste in the menu names the keys where the clipboard may not be read, and pastes no older copy', async () => {
    await openEditor([box('a')])
    copy('a')
    systemClipboard({ read: async () => Promise.reject(new Error('refused')) })
    menuPaste()
    await vi.waitFor(() => expect(lastToast()?.text).toMatch(/Press .+ to paste/))
    expect(elements()).toHaveLength(1)
  })

  it('text copied in another program after an element pastes as that text', async () => {
    await openEditor([box('a')])
    copy('a')
    clip('paste', { 'text/plain': 'A newer sentence' })
    await vi.waitFor(() => expect(elements()).toHaveLength(2))
    expect(texts()).toEqual(['A newer sentence'])
  })

  it('a copied element pastes as the element, also when only its text reached the clipboard', async () => {
    await openEditor([createText({ id: 't', text: 'Title' }), box('a')])
    const data = copy('t', 'a')
    expect(data['text/plain']).toBe('Title')
    clip('paste', data)
    expect(elements()).toHaveLength(4)
    clip('paste', { 'text/plain': 'Title' })
    await vi.waitFor(() => expect(elements()).toHaveLength(6))
    expect(elements().filter((e) => e.type === 'shape')).toHaveLength(3)
  })

  it('Ctrl+C with nothing selected leaves the clipboard and the last copy alone', async () => {
    await openEditor([box('a')])
    const data = copy('a')
    expect(copy()).toEqual({})
    clip('paste', data)
    expect(elements()).toHaveLength(2)
  })

  it('a mark that names no copy of ours pastes the text beside it, never an older copy', async () => {
    await openEditor([box('a')])
    copy('a')
    clip('paste', { [MARK]: 'other', 'text/plain': 'Beside' })
    await vi.waitFor(() => expect(texts()).toEqual(['Beside']))
    expect(elements()).toHaveLength(2)
  })

  it('Paste in the menu goes to the page it was chosen on, also when another is shown before the clipboard is read', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"/>'
    const text = (s: string) => ({ text: async () => s })
    const cases: [string, Record<string, unknown>][] = [
      ['text', { 'text/plain': text('From Word') }],
      ['image', { 'image/svg+xml': new Blob([svg], { type: 'image/svg+xml' }) }],
      // our own copy, by its text
      ['shape', { 'text/plain': text('Title') }],
    ]
    const on = (page: number) => editor.doc.pages[page]!.elements
    for (const [type, blobs] of cases) {
      await openEditor([createText({ id: 't', text: 'Title' }), box('a')])
      copy('t', 'a')
      const item = { types: Object.keys(blobs), getType: async (t: string) => blobs[t] }
      systemClipboard({ read: async () => [item] })
      menuPaste()
      editor.addPage()
      editor.addElements([box('other')])
      await vi.waitFor(() => expect(on(0).length).toBeGreaterThan(2))
      expect(on(0).at(-1)!.type).toBe(type)
      expect(on(1).map((e) => e.id)).toEqual(['other'])
      expect(editor.selection).toEqual(['other'])
    }

    // into the empty frame selected then
    await openEditor([createImage({ id: 'frame', src: '' })])
    editor.select(['frame'])
    const blob = new Blob([svg], { type: 'image/svg+xml' })
    systemClipboard({ read: async () => [{ types: [blob.type], getType: async () => blob }] })
    menuPaste()
    editor.addPage()
    await vi.waitFor(() => expect([...on(0), ...on(1)].some((e) => 'src' in e && e.src)).toBe(true))
    expect(on(0)).toMatchObject([{ id: 'frame', src: expect.stringContaining('data:') }])
    expect(on(1)).toEqual([])

    // the desktop app that may not read it
    await openEditor([box('a')])
    copy('a')
    vi.stubGlobal('gladofficeDesktop', {})
    systemClipboard({ read: async () => Promise.reject(new Error('refused')) })
    menuPaste()
    editor.addPage()
    await vi.waitFor(() => expect(on(0)).toHaveLength(2))
    expect(on(1)).toEqual([])
  })

  it('Paste in the menu reads the system clipboard, and in an app that may not, takes our own copy', async () => {
    await openEditor([box('a')])
    copy('a')
    const blob = { text: async () => 'From Word' }
    systemClipboard({ read: async () => [{ types: ['text/plain'], getType: async () => blob }] })
    menuPaste()
    await vi.waitFor(() => expect(texts()).toEqual(['From Word']))

    vi.stubGlobal('gladofficeDesktop', {})
    systemClipboard({ read: async () => Promise.reject(new Error('refused')) })
    menuPaste()
    await vi.waitFor(() => expect(elements()).toHaveLength(3))
    expect(elements()[2]!.type).toBe('shape')
  })
})

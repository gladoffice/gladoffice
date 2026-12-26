// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { insertImageFromDataUrl, placePicture } from '@gladoffice/docs-core/editor/image-actions'
import {
  pasteFromClipboard,
  pastePayload,
  type ClipboardPayload,
} from '@gladoffice/docs-core/editor/paste-actions'
import { mockClipboard } from './helpers/clipboard'

vi.mock('react', () => {
  throw new Error('Clipboard lifecycle handling must not load React')
})
const editors: Editor[] = []
const images: DeferredImage[] = []
const readers: DeferredReader[] = []
const dataUrl = 'data:image/png;base64,Yml0bWFw'
class DeferredImage {
  naturalWidth = 24
  naturalHeight = 12
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  src = ''
  constructor() {
    images.push(this)
  }
}
class DeferredReader {
  result = dataUrl
  onload: (() => void) | null = null
  constructor() {
    readers.push(this)
  }
  readAsDataURL() {}
}
const payload: ClipboardPayload = { html: '', text: 'Clipboard replacement', image: null }
const stops = ['read-only', 'destroyed'] as const
function stop(editor: Editor, state: (typeof stops)[number]) {
  if (state === 'destroyed') editor.destroy()
  else editor.setEditable(false)
}
function setup() {
  vi.stubGlobal('Image', DeferredImage)
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Original' }] }],
    },
    // Browser E2E covers scrolling; JSDOM has no Range geometry.
    editorProps: { handleScrollToSelection: () => true },
  })
  editor.commands.selectAll()
  editors.push(editor)
  return editor
}
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  images.length = readers.length = 0
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it.each(stops)('Docs clipboard does not read for a %s editor', async (state) => {
  const read = vi.fn(async () => payload)
  mockClipboard(read)
  const editor = setup()
  stop(editor, state)
  await expect(pasteFromClipboard(editor)).resolves.toBe(false)
  expect(read).not.toHaveBeenCalled()
})

it.each(stops)(
  'Docs clipboard ignores a pending read when the editor becomes %s',
  async (state) => {
    let finish!: (payload: ClipboardPayload) => void
    mockClipboard(() => new Promise((resolve) => (finish = resolve)))
    const editor = setup()
    const before = editor.getJSON()
    const paste = pasteFromClipboard(editor)
    stop(editor, state)
    finish(payload)
    await expect(paste).resolves.toBe(false)
    if (!editor.isDestroyed) expect(editor.getJSON()).toEqual(before)
  },
)

it.each(stops)('Docs image insertion does not decode for a %s editor', async (state) => {
  const editor = setup()
  stop(editor, state)
  const paste = insertImageFromDataUrl(editor, dataUrl)
  expect(images).toHaveLength(0)
  await expect(paste).resolves.toBe(false)
})

it.each(stops)(
  'Docs image insertion ignores decoded pixels after the editor becomes %s',
  async (state) => {
    const editor = setup()
    const before = editor.getJSON()
    const paste = insertImageFromDataUrl(editor, dataUrl)
    expect(images).toHaveLength(1)
    stop(editor, state)
    images[0]!.onload!()
    await expect(paste).resolves.toBe(false)
    if (!editor.isDestroyed) expect(editor.getJSON()).toEqual(before)
  },
)

it.each(stops)(
  'Docs picture paste ignores a Blob read after the editor becomes %s',
  async (state) => {
    vi.stubGlobal('FileReader', DeferredReader)
    const editor = setup()
    const before = editor.getJSON()
    expect(pastePayload(editor, { ...payload, image: new Blob(['bitmap']) }, 'picture')).toBe(true)
    expect(readers).toHaveLength(1)
    stop(editor, state)
    readers[0]!.onload!()
    expect(images).toHaveLength(0)
    if (!editor.isDestroyed) expect(editor.getJSON()).toEqual(before)
  },
)

it('Docs image insertion still inserts decoded pixels and undoes while editing is active', async () => {
  const editor = setup()
  const before = editor.getJSON()
  const paste = insertImageFromDataUrl(editor, dataUrl)
  images[0]!.onload!()
  await expect(paste).resolves.toBe(true)
  const pictures: unknown[] = []
  editor.state.doc.descendants((node) => {
    if (node.attrs.blockType === 'image') pictures.push(node.attrs.genImage)
  })
  expect(pictures).toEqual([{ base64: 'Yml0bWFw', mime: 'image/png', widthPx: 24, heightPx: 12 }])
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(before)
})

function upload(editor: Editor, label: string) {
  const done = insertImageFromDataUrl(editor, dataUrl, label)
  const image = images.at(-1)!
  return () => {
    image.onload!()
    return done
  }
}

function pictureLabels(editor: Editor) {
  return editor.state.doc.content.content
    .filter((node) => node.attrs.blockType === 'image')
    .map((node) => node.attrs.label)
}

it('undoing the first upload keeps the second before an existing picture', async () => {
  const editor = setup()
  placePicture(editor, { label: 'existing' })
  editor.commands.setTextSelection(9)
  const first = upload(editor, 'first')
  const second = upload(editor, 'second')
  await first()
  editor.commands.undo()
  await second()
  expect(pictureLabels(editor)).toEqual(['second', 'existing'])
})

it('uploads in an empty paragraph keep their order when the second finishes first', async () => {
  const editor = setup()
  editor.commands.deleteSelection()
  const first = upload(editor, 'first')
  const second = upload(editor, 'second')
  await second()
  await first()
  expect(pictureLabels(editor)).toEqual(['first', 'second'])
})

it('the middle upload lands between two pictures that finished earlier', async () => {
  const editor = setup()
  editor.commands.setTextSelection(9)
  const a = upload(editor, 'A')
  const b = upload(editor, 'B')
  const c = upload(editor, 'C')
  await a()
  await c()
  await b()
  expect(pictureLabels(editor)).toEqual(['A', 'B', 'C'])
})

it('ribbon paste follows the original caret through undo', async () => {
  const editor = setup()
  editor.commands.insertContentAt(1, 'abc')
  editor.commands.setTextSelection(7)
  let finish!: (payload: ClipboardPayload) => void
  mockClipboard(() => new Promise((resolve) => (finish = resolve)))
  const paste = pasteFromClipboard(editor)
  editor.commands.undo()
  editor.commands.selectAll()
  finish({ ...payload, text: '!' })
  expect(await paste).toBe(true)
  expect(editor.state.doc.textContent).toBe('Ori!ginal')
})

it('a picture paste keeps its place through file read and decode', async () => {
  vi.stubGlobal('FileReader', DeferredReader)
  const editor = setup()
  editor.commands.setTextSelection(4)
  pastePayload(editor, { ...payload, image: new Blob(['bitmap']) }, 'picture')
  editor.commands.setTextSelection(1)
  readers[0]!.onload!()
  await vi.waitFor(() => expect(images).toHaveLength(1))
  editor.commands.selectAll()
  images[0]!.onload!()
  await vi.waitFor(() => expect(editor.state.doc.child(0).textContent).toBe('Ori'))
  expect(editor.state.doc.child(2).textContent).toBe('ginal')
})

it('typing elsewhere during picture decoding keeps the new caret', async () => {
  vi.stubGlobal('FileReader', DeferredReader)
  const editor = setup()
  editor.commands.setTextSelection({ from: 1, to: 4 })
  const image = new Blob(['bitmap'], { type: 'image/png' })
  mockClipboard(async () => ({ html: '', text: '', image }))
  const paste = pasteFromClipboard(editor)
  editor.commands.setTextSelection(9)
  await vi.waitFor(() => expect(readers).toHaveLength(1))
  readers[0]!.onload!()
  await vi.waitFor(() => expect(images).toHaveLength(1))
  editor.commands.insertContent('!')
  images[0]!.onload!()
  expect(await paste).toBe(true)
  expect(editor.state.doc.firstChild!.attrs.blockType).toBe('image')
  editor.commands.insertContent('?')
  expect(editor.state.doc.textContent).toBe('ginal!?')
})

it('ribbon paste undoes separately from typing at its target', async () => {
  const editor = setup()
  editor.commands.setTextSelection(4)
  mockClipboard(async () => ({ ...payload, text: '!' }))
  const paste = pasteFromClipboard(editor)
  editor.commands.insertContent('abc')
  editor.commands.setTextSelection(1)
  await paste
  expect(editor.state.doc.textContent).toBe('Ori!abcginal')
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('Oriabcginal')
})

it('a pending paste leaves text restored by undo intact', async () => {
  const editor = setup()
  editor.commands.insertContent('edited')
  editor.commands.selectAll()
  mockClipboard(async () => payload)
  const paste = pasteFromClipboard(editor)
  editor.commands.undo()
  await paste
  expect(editor.state.doc.textContent).toBe('Original')
})

// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { TextElement } from '../../types'
import { createShape, createText } from '../../utils/factory'
import { directText, shownParagraph } from '../toolbar/textStyle'
import {
  closeEditor,
  cmd,
  elements,
  nodeOf,
  openEditor,
  pointer,
  stubBrowser,
} from '../test-editor'

beforeAll(stubBrowser)
afterEach(closeEditor)

function editText(id: string) {
  const node = nodeOf(id)
  node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
  flushSync()
  return node.querySelector<HTMLElement>('[contenteditable="true"]')!
}

it('the text editor enables spell check', async () => {
  const text = createText({ id: 'text', text: 'A short sentence' })
  await openEditor([text])
  expect(editText(text.id).getAttribute('spellcheck')).toBe('true')
})

it('Ctrl+] and ⌘+[ stay in the text editor and keep layer order', async () => {
  const text = createText({ id: 'text', text: 'Resize this text' })
  await openEditor([createShape({ id: 'behind' }), text, createShape({ id: 'in-front' })])
  const box = editText(text.id)
  const onWindowKey = vi.fn()
  window.addEventListener('keydown', onWindowKey)
  try {
    for (const key of [
      { key: ']', ctrlKey: true },
      { key: '[', metaKey: true },
    ]) {
      const event = new KeyboardEvent('keydown', { ...key, bubbles: true, cancelable: true })
      box.dispatchEvent(event)
      flushSync()
      expect(event.defaultPrevented).toBe(true)
      expect(onWindowKey).not.toHaveBeenCalled()
      expect(elements().map((el) => el.id)).toEqual(['behind', 'text', 'in-front'])
    }
  } finally {
    window.removeEventListener('keydown', onWindowKey)
  }
})

it('a list shows its bullets while it is edited', async () => {
  const text = createText({
    id: 'text',
    text: 'First item\nSecond item',
    listStyle: 'bullet',
    paragraphs: [{ runs: [{ text: 'First item' }] }, { level: 1, runs: [{ text: 'Second item' }] }],
  })
  await openEditor([text])
  const blocks = Array.from(editText(text.id).querySelectorAll<HTMLElement>(':scope > div'))
  expect(blocks.map((block) => [block.textContent, block.dataset.listItem])).toEqual([
    ['First item', 'bullet'],
    ['Second item', 'bullet'],
  ])
  expect(blocks.map((block) => block.style.marginInlineStart)).toEqual(['1.4em', '2.8em'])
  // the marker itself, inline on the block (no stylesheet in the editor's opening)
  expect(blocks.map((block) => [block.style.display, block.style.listStyleType])).toEqual([
    ['list-item', 'disc'],
    ['list-item', 'disc'],
  ])
})

/** a phone keyboard's word, still composed: no compositionend until a space or a suggestion */
function compose(box: HTMLElement, text: string) {
  box.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  box.textContent = text
  const typed = { bubbles: true, isComposing: true, inputType: 'insertCompositionText' }
  box.dispatchEvent(new InputEvent('input', { ...typed, data: text }))
}

it.each([
  ['a tap beside it', () => pointer(cmd('canvas.marquee')!, 'pointerdown', 900, 900)],
  ['another page', () => editor.setPageIndex(1)],
  ['a command', () => editor.stopTextEdit()],
])('a word still being composed is kept when %s ends the text edit', async (_, end) => {
  const text = createText({ id: 'text', x: 100, y: 100, text: 'Your headline' })
  await openEditor([text])
  editor.addPage()
  editor.setPageIndex(0)
  flushSync()
  compose(editText(text.id), 'Summer party')
  end()
  flushSync()
  expect(editor.editingTextId).toBeNull()
  const kept = () => editor.doc.pages[0]!.elements.find((el) => el.id === 'text')
  expect(kept()).toMatchObject({ text: 'Summer party' })
})

it('a save and the unsaved mark have the word still being composed; the box is not redrawn', async () => {
  const text = createText({ id: 'text', text: 'Your headline' })
  await openEditor([text])
  const box = editText(text.id)
  compose(box, 'Sale')
  const node = box.firstChild
  flushSync()
  // the shell takes a recovery copy, when the page is hidden, of an unsaved tab only
  expect(editor.dirty).toBe(true)
  expect(editor.documentNow.pages[0]!.elements[0]).toMatchObject({ text: 'Sale' })
  expect(box.firstChild).toBe(node)
  expect(editor.editingTextId).toBe('text')
})

it('Escape of an input method keeps the text edit open; the next Escape ends it', async () => {
  const text = createText({ id: 'text', text: 'Your headline' })
  await openEditor([text])
  const box = editText(text.id)
  compose(box, 'Sale')
  const escape = (isComposing: boolean) => {
    const key = { key: 'Escape', isComposing, bubbles: true, cancelable: true }
    box.dispatchEvent(new KeyboardEvent('keydown', key))
    flushSync()
  }
  escape(true)
  expect(editor.editingTextId).toBe('text')
  escape(false)
  expect(editor.editingTextId).toBeNull()
  expect(elements()[0]).toMatchObject({ text: 'Sale' })
})

/** `text` put in the box's first line, as typing leaves it: the caret behind it */
function type(box: HTMLElement, text: string) {
  const line = box.firstElementChild!
  line.textContent = text
  document.getSelection()!.collapse(line.firstChild, text.length)
  box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
  flushSync()
}
const firstRtl = () => (elements()[0] as TextElement).paragraphs?.[0]?.rtl

it('Hebrew typed in a text box is right to left at once, the caret where it was', async () => {
  await openEditor([createText({ id: 'text', text: 'Your headline' })])
  const box = editText('text')
  type(box, 'ש')
  expect(elements()[0]).toMatchObject({ text: 'ש' })
  expect(firstRtl()).toBe(true)
  expect((box.firstElementChild as HTMLElement).style.direction).toBe('rtl')
  expect(document.getSelection()!.focusOffset).toBe(1)
  // it stays so as the line goes on, a Latin word in it included
  type(box, 'שלום ABC')
  expect(firstRtl()).toBe(true)
  type(box, 'A')
  expect(firstRtl()).toBe(undefined)
})

it('a word composed on a phone takes its direction when it is done', async () => {
  await openEditor([createText({ id: 'text', text: 'Your headline' })])
  const box = editText('text')
  compose(box, 'שלום')
  expect(firstRtl()).toBe(undefined)
  expect(box.textContent).toBe('שלום')
  box.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  flushSync()
  expect(firstRtl()).toBe(true)
})

it('a direction set by hand stays, in an empty box too', async () => {
  await openEditor([createText({ id: 'text', text: '', placeholder: 'title' })])
  const box = editText('text')
  directText(['text'], true)
  flushSync()
  type(box, 'A')
  expect(firstRtl()).toBe(true)
  editor.stopTextEdit()
  flushSync()
  // all of its text typed over later
  const again = editText('text')
  type(again, 'Hello')
  expect(firstRtl()).toBe(true)
  directText(['text'], false)
  flushSync()
  type(again, 'ש')
  expect(firstRtl()).toBe(undefined)
})

it('Arabic in a list goes to the right with its bullets, inside the box', async () => {
  await openEditor([createText({ id: 'text', text: 'First item', listStyle: 'bullet' })])
  const paragraph = () => {
    const el = elements()[0] as TextElement
    return [el.paragraphs?.[0]?.rtl, el.paragraphs?.[0]?.align ?? el.align]
  }
  const box = editText('text')
  type(box, 'البند')
  expect(paragraph()).toEqual([true, 'right'])
  // the room of the bullet is on the side the paragraph starts at, not on the box's left
  const line = box.firstElementChild as HTMLElement
  expect([line.style.textAlign, line.style.marginInlineStart]).toEqual(['right', '1.4em'])
  expect(box.style.paddingLeft).toBe('')
  type(box, 'Item')
  expect(paragraph()).toEqual([undefined, 'left'])
  editor.stopTextEdit()
  // the menu's command does the same, and the toolbar shows it
  directText(['text'], true)
  flushSync()
  expect(paragraph()).toEqual([true, 'right'])
  expect(shownParagraph(elements()[0] as TextElement).align).toBe('right')
  expect(nodeOf('text').querySelector<HTMLElement>('[data-list-marker]')!.style.textAlign).toBe(
    'start',
  )
})

it("a list's text starts where it does on the slide while it is edited", async () => {
  const marker = { text: '•', x: 20, indent: 65, width: 10, height: 10 }
  const runs = [{ text: 'Item' }]
  await openEditor([
    createText({ id: 'text', text: 'Item\nItem', paragraphs: [{ marker, runs }, { runs }] }),
  ])
  const shown = [...nodeOf('text').querySelectorAll<HTMLElement>('[data-para-index]')]
  const starts = shown.map((row) => {
    const width = row.querySelector<HTMLElement>('[data-list-marker]')!.style.width
    return [row.style.paddingInlineStart, width]
  })
  expect(starts).toEqual([
    ['20px', '45px'],
    ['', '1.4em'],
  ])
  const lines = [...editText('text').children] as HTMLElement[]
  expect(lines.map((line) => line.style.marginInlineStart)).toEqual(['65px', '1.4em'])
})

it('Escape out of a text gives the canvas the focus', async () => {
  await openEditor([createText({ id: 'text', text: 'Your headline' })])
  const box = editText('text')
  expect(document.activeElement).toBe(box)
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  flushSync()
  const canvas = cmd('canvas.marquee')
  expect(document.activeElement).toBe(canvas)
  // a screen reader says which page it is
  const name = document.getElementById(canvas?.getAttribute('aria-labelledby') ?? '')
  expect(name?.textContent.trim()).toBe('Page 1 / 1')
  expect(editor.selection).toEqual(['text'])
})

it('typing on a phone with its keyboard open hides the slide strip and the notes', async () => {
  const media = window.matchMedia
  window.matchMedia = ((query: string) => ({
    ...media(query),
    matches: query.includes('max-width: 639px'),
  })) as never
  // the editor's frame, 627 px high under the tab bar of a page 667 px high. The keyboard covers
  // the page: both keep their height, and only the page's visual viewport gets lower
  const view = Object.assign(new EventTarget(), { height: 667, scale: 1, offsetTop: 0 })
  const page = { visualViewport: view, frameElement: null, innerHeight: 667 }
  const frame = document.createElement('iframe')
  Object.defineProperty(frame, 'ownerDocument', { value: { defaultView: page } })
  frame.getBoundingClientRect = () => new DOMRect(0, 40, 375, 627)
  vi.stubGlobal('frameElement', frame)
  vi.stubGlobal('innerHeight', 627)
  vi.stubGlobal(
    'visualViewport',
    Object.assign(new EventTarget(), { height: 627, scale: 1, offsetTop: 0 }),
  )
  const see = (height: number, scale = 1, offsetTop = 0) => {
    const type = view.offsetTop === offsetTop ? 'resize' : 'scroll'
    Object.assign(view, { height, scale, offsetTop }).dispatchEvent(new Event(type))
    flushSync()
  }
  try {
    const { host } = await openEditor([createText({ id: 'text', text: 'Title' })], { kind: 'deck' })
    const root = host.querySelector<HTMLElement>('.artboard-root')!
    const rows = ['.add-slide', '[data-notes-pane]', '.status-bar', '[data-panel-tabs]']
    const count = () => rows.filter((s) => host.querySelector(s)).length
    const shown = () => [count(), root.style.paddingBottom]
    editText('text')
    expect(shown()).toEqual([4, ''])
    // a phone's pixels are smaller than CSS px: no keyboard is less than one
    see(666.4)
    expect(shown()).toEqual([4, ''])
    see(367)
    // the editor ends where the keyboard begins
    expect(shown()).toEqual([0, '300px'])
    // iOS also moves what is seen down the page
    see(367, 1, 100)
    expect(shown()).toEqual([0, '200px'])
    // two fingers that zoom the page are no keyboard
    see(333.5, 2)
    expect(shown()).toEqual([4, ''])
    see(367)
    editor.stopTextEdit()
    flushSync()
    expect(shown()).toEqual([4, ''])
  } finally {
    window.matchMedia = media
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  }
})

it('a composition cancelled with Escape leaves no undo step', async () => {
  const text = createText({ id: 'text', text: 'Your headline' })
  await openEditor([text])
  const steps = editor.past.length
  const box = editText(text.id)
  const line = box.firstElementChild!.firstChild as Text
  box.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  for (const now of ['Your headline ni', 'Your headline']) {
    line.data = now
    box.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
  }
  box.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  editor.stopTextEdit()
  flushSync()
  expect(elements()[0]).toMatchObject({ text: 'Your headline' })
  expect(editor.past.length).toBe(steps)
})

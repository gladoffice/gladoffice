// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The cheat sheet's keys (components/dialogs/ShortcutsDialog.svelte), each pressed and its
// effect on the document asserted: quick insert, the clipboard, select all, nudging, zoom,
// the show, saving, editing a text box or a table, and auto layout on a website.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { createDocument, createShape, createText } from '../utils/factory'
import { createTable } from '../utils/table'
import { bindShortcuts } from './shortcuts'
import { ui } from './uiState.svelte'
import type { ArtboardDocument, CanvasElement, GroupElement } from '../types'

let unbind: (() => void) | undefined
afterEach(() => {
  unbind?.()
  unbind = undefined
  ui.presenting = false
  document.body.replaceChildren()
})

function open(
  elements: CanvasElement[] = [],
  kind: ArtboardDocument['kind'] = 'design',
  request?: (what: string) => void,
) {
  const doc = { ...createDocument({ width: 1080, height: 1080 }), kind }
  doc.pages[0]!.elements = elements
  editor.loadDoc(doc)
  unbind = bindShortcuts(
    request ? { request } : {},
    document.body.appendChild(document.createElement('div')),
  )
}
const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = window) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }))
const release = (key: string) =>
  window.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }))
const els = () => editor.doc.pages[0]!.elements
const box = (id: string, x = 100, y = 100) =>
  createShape({ id, shapeId: 'rect', x, y, width: 100, height: 100 })

describe('quick insert keys', () => {
  it('R adds a square rectangle, C a circle and L a line, each selected', () => {
    open()
    press('r')
    press('c')
    press('l')
    const [rect, circle, line] = els()
    expect(rect).toMatchObject({ type: 'shape', shapeId: 'rect' })
    expect(rect!.width).toBe(rect!.height)
    expect(circle).toMatchObject({ type: 'shape', shapeId: 'circle' })
    expect(line?.type).toBe('line')
    expect(editor.selection).toEqual([line!.id])
  })
})

describe('clipboard and selection keys', () => {
  it('a Russian layout selects all, cuts, undoes and saves by the place of the key', () => {
    const request = vi.fn()
    open([box('a'), box('b', 300)], 'design', request)
    press('ф', { ctrlKey: true, code: 'KeyA' })
    expect(editor.selection).toEqual(['a', 'b'])
    press('ч', { ctrlKey: true, code: 'KeyX' })
    expect(els()).toHaveLength(0)
    press('я', { ctrlKey: true, code: 'KeyZ' })
    expect(els()).toHaveLength(2)
    press('ы', { ctrlKey: true, code: 'KeyS' })
    expect(request).toHaveBeenCalledWith('save')
    // Dvorak: Ctrl+; on the Z key undoes nothing
    editor.select(['a'])
    press('x', { ctrlKey: true, code: 'KeyB' })
    press(';', { ctrlKey: true, code: 'KeyZ' })
    expect(els()).toHaveLength(1)
  })

  it('Ctrl+Z and Ctrl+Y act with the focus on a Select, whose other keys stay its own', () => {
    open([box('a'), box('b', 300)])
    const select = document.body.lastElementChild!.appendChild(document.createElement('button'))
    select.setAttribute('role', 'combobox')
    editor.select(['a'])
    press('x', { ctrlKey: true })
    press('z', { ctrlKey: true }, select)
    expect(els()).toHaveLength(2)
    press('y', { ctrlKey: true }, select)
    expect(els()).toHaveLength(1)
    press('r', {}, select)
    expect(els()).toHaveLength(1)
  })

  // Ctrl+V is the canvas's paste event (e2e/web/middle-paste.spec.ts); here the paste it runs
  it('Ctrl+X cuts the selection, and a paste brings it back with a fresh id', () => {
    open([box('a'), box('b', 300)])
    editor.select(['a'])
    press('x', { ctrlKey: true })
    expect(els().map((e) => e.id)).toEqual(['b'])
    editor.paste()
    const pasted = els().at(-1)!
    expect(els()).toHaveLength(2)
    expect(pasted.id).not.toBe('a')
    expect(pasted.x).toBe(116)
  })

  it('Ctrl+C copies on the canvas: a paste adds a copy and the original stays', () => {
    open([box('a')])
    editor.select(['a'])
    press('c', { ctrlKey: true })
    expect(els()).toHaveLength(1)
    editor.paste()
    expect(els().map((e) => e.id)[0]).toBe('a')
    expect(els()).toHaveLength(2)
  })

  it('Ctrl+A selects every element that is neither locked nor hidden', () => {
    const locked = { ...box('locked'), locked: true }
    const hidden = { ...box('hidden'), hidden: true }
    open([box('a'), locked, hidden, box('b')])
    press('a', { ctrlKey: true })
    expect(editor.selection).toEqual(['a', 'b'])
  })
})

describe('nudge keys', () => {
  it('an arrow moves the selection 1 px; held presses until keyup are one undo step', () => {
    open([box('a')])
    editor.select(['a'])
    press('ArrowRight')
    press('ArrowRight')
    press('ArrowDown')
    release('ArrowDown')
    expect(els()[0]).toMatchObject({ x: 102, y: 101 })
    editor.undo()
    expect(els()[0]).toMatchObject({ x: 100, y: 100 })
  })
})

describe('view keys', () => {
  it('Ctrl+- zooms out by the step Ctrl+= zooms in', () => {
    open()
    editor.setViewport(1, { x: 0, y: 0 })
    press('-', { ctrlKey: true })
    expect(editor.zoom).toBeCloseTo(0.8)
    press('=', { ctrlKey: true })
    expect(editor.zoom).toBeCloseTo(1)
  })

  it('Ctrl+Alt+P starts the show', () => {
    open()
    press('p', { ctrlKey: true, altKey: true, code: 'KeyP' })
    expect(ui.presenting).toBe(true)
    expect(ui.dialog).not.toBe('print')
  })

  it('Ctrl+S asks the host to save and Ctrl+Shift+S to save as', () => {
    const request = vi.fn()
    open([], 'design', request)
    press('s', { ctrlKey: true })
    press('S', { ctrlKey: true, shiftKey: true })
    expect(request.mock.calls).toEqual([['save'], ['save-as']])
  })
})

describe('editing keys', () => {
  it('F2 edits the selected text box, and Enter or F2 on a table edits its first cell', () => {
    const table = createTable({ rows: 2, cols: 2 })
    open([createText({ id: 'words', text: 'Words' }), table])
    editor.select(['words'])
    press('F2')
    expect(editor.editingTextId).toBe('words')
    editor.stopTextEdit()
    editor.select([table.id])
    press('F2')
    expect(editor.editingTextId).toBe(`${table.id}:0:0`)
    editor.stopTextEdit()
    editor.select([table.id])
    press('Enter')
    expect(editor.editingTextId).toBe(`${table.id}:0:0`)
  })

  it('a typed character on a selected text box opens it and types that character', async () => {
    open([createText({ id: 'words', text: 'Old words' })])
    editor.select(['words'])
    const typed = vi.fn(() => true)
    const real = document.execCommand
    document.execCommand = typed
    try {
      press('N')
      expect(editor.editingTextId).toBe('words')
      // the edit box selects all its text as it opens, so the inserted key replaces it
      await vi.waitFor(() => expect(typed).toHaveBeenCalledWith('insertText', false, 'N'))
    } finally {
      document.execCommand = real
    }
  })
})

describe('auto layout keys on a website', () => {
  it('Shift+A groups two selected elements and gives the group auto layout, one undo step', () => {
    open([box('a', 0, 0), box('b', 200, 0)], 'site')
    editor.select(['a', 'b'])
    press('A', { shiftKey: true })
    const group = els()[0] as GroupElement
    expect(els()).toHaveLength(1)
    expect(group.type).toBe('group')
    expect(group.autoLayout).toBeTruthy()
    editor.undo()
    expect(els().map((e) => e.id)).toEqual(['a', 'b'])
  })

  /** the ids in the frame that holds `a` */
  const order = (list: CanvasElement[] = els()): string[] => {
    if (list.some((e) => e.id === 'a')) return list.map((e) => e.id)
    return list.flatMap((e) => (e.type === 'group' ? order(e.children) : []))
  }

  it('on a right-to-left page the left arrow moves a child later, the way the row runs', () => {
    const words = (id: string, text: string, x: number) =>
      createText({ id, text, x, y: 0, width: 150, height: 40 })
    open(
      [words('a', 'الرئيسية', 400), words('b', 'منتجاتنا', 200), words('c', 'اتصل بنا', 0)],
      'site',
    )
    editor.select(['a', 'b', 'c'])
    press('A', { shiftKey: true })
    expect(order()).toEqual(['a', 'b', 'c'])
    editor.select(['a'])
    press('ArrowLeft')
    release('ArrowLeft')
    expect(order()).toEqual(['b', 'a', 'c'])
    press('ArrowRight')
    release('ArrowRight')
    expect(order()).toEqual(['a', 'b', 'c'])
    press('ArrowDown')
    expect(order()).toEqual(['b', 'a', 'c'])
  })

  it('an arrow moves a child of an auto layout frame later in it instead of nudging it', () => {
    open([box('a', 0, 0), box('b', 200, 0), box('c', 400, 0)], 'site')
    editor.select(['a', 'b', 'c'])
    press('A', { shiftKey: true })
    const top = els().map((e) => e.id)
    expect(order()).toEqual(['a', 'b', 'c'])
    editor.select(['a'])
    press('ArrowRight')
    release('ArrowRight')
    expect(order()).toEqual(['b', 'a', 'c'])
    expect(els().map((e) => e.id)).toEqual(top)
    press('ArrowLeft')
    release('ArrowLeft')
    expect(order()).toEqual(['a', 'b', 'c'])
  })
})

describe('PowerPoint habits (docs/spec/editors/design-editing.md, PowerPoint and Canva habits)', () => {
  const canvas = () => {
    const v = document.body.firstElementChild!.appendChild(document.createElement('div'))
    v.className = 'artboard-viewport'
    return v
  }
  const on = (target: Element, key: string, init: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(e)
    return e.defaultPrevented
  }

  it("Ctrl+M adds a page after the current one, a deck's with the next layout", () => {
    open([], 'deck')
    editor.addPage()
    editor.setPageIndex(0)
    const first = editor.doc.pages.map((p) => p.id)
    expect(on(document.body, 'm', { ctrlKey: true, code: 'KeyM' })).toBe(true)
    expect(editor.doc.pages).toHaveLength(3)
    expect(editor.pageIndex).toBe(1)
    expect(editor.doc.pages[2]!.id).toBe(first[1])
    // a deck's new slide comes with the layout New Slide gives
    expect(editor.doc.pages[1]!.layout).toBeTruthy()
    // a design adds a plain page; ⌘M on a Mac too
    unbind?.()
    open([], 'design')
    expect(on(document.body, 'm', { metaKey: true, code: 'KeyM' })).toBe(true)
    expect(editor.doc.pages).toHaveLength(2)
    expect(editor.pageIndex).toBe(1)
  })

  it('Page Down and Page Up on the canvas go to the next and previous page', () => {
    open()
    editor.addPage()
    editor.addPage()
    editor.setPageIndex(0)
    const v = canvas()
    expect(on(v, 'PageDown')).toBe(true)
    expect(editor.pageIndex).toBe(1)
    on(v, 'PageDown')
    on(v, 'PageDown')
    expect(editor.pageIndex).toBe(2)
    expect(on(v, 'PageUp')).toBe(true)
    expect(editor.pageIndex).toBe(1)
  })

  it("Ctrl+] and Ctrl+[ change a selected text box's size by 1 pt and keep the layer order for other elements", () => {
    open([createText({ id: 't', fontSize: 40 }), box('a'), box('b')], 'deck')
    const size = () => (els()[0] as { fontSize: number }).fontSize
    editor.select(['t'])
    press(']', { ctrlKey: true })
    // 1 pt is 2 px in a deck
    expect(size()).toBe(42)
    press('[', { ctrlKey: true })
    press('[', { ctrlKey: true })
    expect(size()).toBe(38)
    expect(els().map((e) => e.id)).toEqual(['t', 'a', 'b'])
    // a shape: layer order as before
    editor.select(['a'])
    press(']', { ctrlKey: true })
    expect(els().map((e) => e.id)).toEqual(['t', 'b', 'a'])
    // in a design 1 pt is the size field's 1 px
    unbind?.()
    open([createText({ id: 't', fontSize: 40 })])
    editor.select(['t'])
    press(']', { metaKey: true })
    expect(size()).toBe(41)
  })

  it('Ctrl+B, Ctrl+I and Ctrl+U style the selected text boxes, and one undo takes a key back', () => {
    open([createText({ id: 't', fontWeight: 400 }), createText({ id: 'u' }), box('a')])
    editor.select(['a', 't', 'u'])
    press('b', { ctrlKey: true })
    expect(els().slice(0, 2)).toMatchObject([{ fontWeight: 700 }, { fontWeight: 700 }])
    editor.undo()
    expect(els()[0]).toMatchObject({ fontWeight: 400 })
    press('i', { ctrlKey: true })
    press('u', { metaKey: true })
    expect(els()[0]).toMatchObject({ italic: true, underline: true })
    press('i', { ctrlKey: true })
    expect(els()[0]).toMatchObject({ italic: false, underline: true })
    // a shape alone: the browser keeps the key
    editor.select(['a'])
    const key = new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, cancelable: true })
    window.dispatchEvent(key)
    expect(key.defaultPrevented).toBe(false)
  })

  it('letter keys insert only from the canvas, never from the outline view or the notes', () => {
    open([createText({ id: 'keep', text: 'Keep me' })], 'deck')
    const root = document.body.firstElementChild!
    const outline = root.appendChild(document.createElement('div'))
    outline.setAttribute('data-outline-view', '')
    const button = outline.appendChild(document.createElement('button'))
    const notes = root.appendChild(document.createElement('textarea'))
    for (const target of [button, notes]) {
      expect(on(target, 't')).toBe(false)
      expect(on(target, 'r')).toBe(false)
    }
    // a selected text box is not typed into from there either
    editor.select(['keep'])
    expect(on(button, 'x')).toBe(false)
    expect(editor.editingTextId).toBeNull()
    expect(els()).toHaveLength(1)
    // from the canvas (and the page body) they insert as before
    editor.clearSelection()
    on(canvas(), 'r')
    on(document.body, 'c')
    expect(els()).toHaveLength(3)
  })
})

it('Typing preserves canvas layers', () => {
  open([box('a'), box('b')])
  editor.select(['b'])
  press('[', { ctrlKey: true, altKey: true, code: 'Digit8' })
  expect.soft(els().map((el) => el.id)).toEqual(['a', 'b'])
  press('Backspace', { isComposing: true })
  expect(els()).toHaveLength(2)
})

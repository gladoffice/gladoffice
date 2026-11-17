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
const press = (key: string, init: KeyboardEventInit = {}) =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }))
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

  it('an arrow moves a child of an auto layout frame later in it instead of nudging it', () => {
    open([box('a', 0, 0), box('b', 200, 0), box('c', 400, 0)], 'site')
    editor.select(['a', 'b', 'c'])
    press('A', { shiftKey: true })
    /** the ids in the frame that holds `a` */
    const order = (list: CanvasElement[] = els()): string[] => {
      if (list.some((e) => e.id === 'a')) return list.map((e) => e.id)
      return list.flatMap((e) => (e.type === 'group' ? order(e.children) : []))
    }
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

// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The editor's keyboard map (docs/spec/editors.md, Slides layout: presenter view).
import { afterEach, describe, expect, it } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { createDocument, createText } from '../utils/factory'
import { bindShortcuts } from './shortcuts'
import { ui } from './uiState.svelte'

let unbind: (() => void) | undefined
afterEach(() => {
  unbind?.()
  ui.presenter = false
  document.body.replaceChildren()
})

function deck() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [createText({ id: 'keep', text: 'Keep me' })]
  editor.loadDoc(doc)
  editor.select(['keep'])
  const root = document.body.appendChild(document.createElement('div'))
  unbind = bindShortcuts({}, root)
}
const press = (key: string, mod = false) =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: mod, bubbles: true }))
const ids = () => editor.doc.pages[0]!.elements.map((e) => e.id)
/** a keydown on `target`, as the browser sends it; true when the editor took it */
const keyOn = (target: Element, key: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(e)
  return e.defaultPrevented
}

describe('shortcuts', () => {
  it('keys typed in presenter view leave the deck behind it alone', () => {
    deck()
    ui.presenter = true
    for (const [key, mod] of [
      ['Delete', false],
      ['d', true],
      ['t', false],
      ['r', false],
      ['1', false],
    ] as const)
      press(key, mod)
    expect(ids()).toEqual(['keep'])
    expect(editor.dirty).toBe(false)
    // without presenter view the same Delete removes the selection
    ui.presenter = false
    press('Delete')
    expect(ids()).toEqual([])
  })

  it('keys pressed in a modal dialog leave the slide behind it alone', () => {
    deck()
    // what Modal.svelte renders (Edit data, Insert table), inside the editor root
    const dialog = document.body.firstElementChild!.appendChild(document.createElement('div'))
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    const button = dialog.appendChild(document.createElement('button'))
    for (const key of ['Backspace', 'Delete', 'c', 't', 'Tab']) keyOn(button, key)
    keyOn(button, 'd', { ctrlKey: true })
    expect(ids()).toEqual(['keep'])
    expect(editor.dirty).toBe(false)
  })

  it('Tab on the page body moves the focus, not the selection', () => {
    deck()
    editor.clearSelection()
    expect(keyOn(document.body, 'Tab')).toBe(false)
    expect(keyOn(document.body, 'Tab', { shiftKey: true })).toBe(false)
    expect(editor.selection).toEqual([])
  })

  it('Tab steps through the elements on the canvas and leaves it past either end', () => {
    deck()
    editor.doc.pages[0]!.elements.push(createText({ id: 'second', text: 'Second' }))
    editor.clearSelection()
    const viewport = document.body.firstElementChild!.appendChild(document.createElement('div'))
    viewport.className = 'artboard-viewport'
    expect(keyOn(viewport, 'Tab')).toBe(true)
    expect(editor.selection).toEqual(['keep'])
    expect(keyOn(viewport, 'Tab')).toBe(true)
    expect(editor.selection).toEqual(['second'])
    // past the last element the browser moves the focus on; nothing wraps around
    expect(keyOn(viewport, 'Tab')).toBe(false)
    expect(editor.selection).toEqual(['second'])
    expect(keyOn(viewport, 'Tab', { shiftKey: true })).toBe(true)
    expect(editor.selection).toEqual(['keep'])
    expect(keyOn(viewport, 'Tab', { shiftKey: true })).toBe(false)
    expect(editor.selection).toEqual(['keep'])
  })
})

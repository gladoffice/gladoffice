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
})

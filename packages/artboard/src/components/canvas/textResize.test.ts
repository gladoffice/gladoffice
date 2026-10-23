// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Resizing a text box (docs/spec/editors.md).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { TextElement } from '../../types'
import { createDocument, createText } from '../../utils/factory'
import SelectionLayer from './SelectionLayer.svelte'

afterEach(() => document.body.replaceChildren())

function load(partial: Partial<TextElement> = {}) {
  const doc = createDocument({ width: 1000, height: 1000 })
  doc.pages[0]!.elements = [
    createText({ id: 'box', text: 'Hello', x: 100, y: 100, width: 300, height: 60, ...partial }),
  ]
  editor.loadDoc(doc)
  editor.zoom = 1
  editor.pan = { x: 0, y: 0 }
  editor.select(['box'])
  render(SelectionLayer, { toPagePoint: (x: number, y: number) => ({ x, y }) })
  flushSync()
}
const box = () => editor.page.elements.find((e) => e.id === 'box') as TextElement
const handle = (h: string) => document.querySelector<HTMLElement>(`[data-handle="${h}"]`)!

/** press a handle, move the pointer to page point (x, y), let go */
async function drag(h: string, from: { x: number; y: number }, to: { x: number; y: number }) {
  await fireEvent.pointerDown(handle(h), { clientX: from.x, clientY: from.y, button: 0 })
  await fireEvent.pointerMove(window, { clientX: to.x, clientY: to.y })
  await fireEvent.pointerUp(window, { clientX: to.x, clientY: to.y })
  flushSync()
}

it('a text box shows top and bottom handles whatever its autofit', () => {
  for (const partial of [
    {},
    { autoHeight: false },
    { autoHeight: false, autofit: 'shrink' as const },
  ]) {
    load(partial)
    const shown = [...document.querySelectorAll<HTMLElement>('[data-handle]')].map(
      (n) => n.dataset.handle,
    )
    expect(shown.sort()).toEqual(['e', 'n', 'ne', 'nw', 's', 'se', 'sw', 'w'])
    document.body.replaceChildren()
  }
})

it("dragging a text box's bottom handle fixes its height in one undo step", async () => {
  load()
  expect(box().autoHeight).not.toBe(false)
  const steps = editor.past.length
  await drag('s', { x: 250, y: 160 }, { x: 250, y: 400 })
  expect(box().autoHeight).toBe(false)
  expect(box().height).toBeCloseTo(300)
  expect(box().y).toBe(100)
  expect(box().width).toBe(300)
  expect(box().fontSize).toBe(createText().fontSize)
  expect(editor.past.length).toBe(steps + 1)
  editor.undo()
  expect(box().autoHeight).not.toBe(false)
  expect(box().height).toBe(60)
})

it('a shrinking box stays shrinking when its height is dragged', async () => {
  load({ autoHeight: false, autofit: 'shrink', fontScale: 0.85 })
  await drag('n', { x: 250, y: 100 }, { x: 250, y: 50 })
  expect(box().autofit).toBe('shrink')
  expect(box().autoHeight).toBe(false)
  expect(box().y).toBe(50)
  expect(box().height).toBeCloseTo(110)
})

it('double-clicking the bottom handle gives the height back to the text', async () => {
  load({ autoHeight: false, height: 400, autofit: 'shrink', fontScale: 0.85 })
  const steps = editor.past.length
  await fireEvent.dblClick(handle('s'))
  expect(box().autoHeight).toBe(true)
  expect(box().autofit).toBeUndefined()
  expect(box().fontScale).toBeUndefined()
  expect(editor.past.length).toBe(steps + 1)
  editor.undo()
  expect(box().autoHeight).toBe(false)
})

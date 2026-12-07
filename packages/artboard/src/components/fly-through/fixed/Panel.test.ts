// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The fixed camera's side panel (docs/spec/fly-through.md, 13.8).
import { fireEvent, render } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { editor } from '../../../store/editorStore.svelte'
import type { FixedFlyThrough } from '../../../types-fly-through'
import { createDocument, createShape } from '../../../utils/factory'
import Panel from './Panel.svelte'

function deck() {
  const doc = createDocument({ width: 1920, height: 1080 })
  const first = doc.pages[0]!
  doc.kind = 'deck'
  doc.pages = ['a', 'b', 'c'].map((id) => ({ ...first, id, elements: [] }))
  doc.pages[0]!.elements = [
    { ...createShape(), id: 'sel', x: 100, y: 200, width: 300, height: 300 },
  ]
  doc.flyThrough = { kind: 'fixed' }
  editor.loadDoc(doc)
}

const scene = () => editor.documentNow.flyThrough as FixedFlyThrough

beforeEach(deck)
afterEach(() => document.body.replaceChildren())

describe('the fixed camera panel', () => {
  it('moving the selected elements into the scene makes them scene objects', async () => {
    editor.selection = ['sel']
    const { container } = render(Panel, { props: { target: {}, stop: 'a' } })
    await fireEvent.click(container.querySelector('[data-fixed-move]')!)
    expect(editor.doc.pages[0]!.elements).toHaveLength(0)
    const [o] = scene().objects!
    expect(o!.element).toMatchObject({ id: 'sel', x: 100, y: 200 })
    expect(o!.states).toEqual({
      a: { x: 100, y: 200, width: 300, height: 300, rotation: 0, opacity: 1 },
    })
    editor.undo()
    expect(editor.documentNow.pages[0]!.elements).toHaveLength(1)
    expect(scene().objects).toBeUndefined()
  })

  it("editing the picked object's place at a stop records its state there in one undo step", async () => {
    editor.mapDocument((d) => {
      ;(d.flyThrough as FixedFlyThrough).objects = [
        {
          element: { ...createShape(), id: 'sun', x: 0, y: 0, width: 100, height: 100 },
          states: { c: { x: 800 } },
        },
      ]
    })
    editor.setPageIndex(1)
    const { container } = render(Panel, { props: { target: {}, stop: 'b' } })
    await fireEvent.click(container.querySelector('[data-fixed-pick="sun"]')!)
    // stop b lies halfway between the element at a and the key at c
    const x = container.querySelector<HTMLInputElement>(
      'input[data-command="fly-through.fixed.x"]',
    )!
    expect(x.value).toBe('400')
    const past = editor.past.length
    // the field shows its unit (docs/spec/shell.md, Units inside number fields)
    expect(document.getElementById(x.getAttribute('aria-describedby')!)!.textContent).toBe('px')
    await fireEvent.input(x, { target: { value: '500' } })
    await fireEvent.blur(x)
    expect(editor.past.length).toBe(past + 1)
    expect(scene().objects![0]!.states!.b).toMatchObject({ x: 500, y: 0, width: 100 })
    // In between clears the key again
    await fireEvent.click(container.querySelector('[data-fixed-between]')!)
    expect(scene().objects![0]!.states).toEqual({ c: { x: 800 } })
  })

  it("the colour at a stop keys the object's fill there, and Remove from the scene takes it out", async () => {
    editor.mapDocument((d) => {
      ;(d.flyThrough as FixedFlyThrough).objects = [
        {
          element: { ...createShape(), id: 'sun', x: 0, y: 0, width: 100, height: 100 },
          states: {},
        },
      ]
    })
    const { container } = render(Panel, { props: { target: {}, stop: 'a' } })
    await fireEvent.click(container.querySelector('[data-fixed-pick="sun"]')!)
    const colour = container.querySelector<HTMLInputElement>('[data-fixed-colour]')!
    await fireEvent.change(colour, { target: { value: '#ff8800' } })
    expect(Object.values(scene().objects![0]!.states!.a!)).toContain('#ff8800')
    const past = editor.past.length
    await fireEvent.click(container.querySelector('[data-fixed-remove]')!)
    expect(scene().objects ?? []).toHaveLength(0)
    expect(editor.past.length).toBe(past + 1)
    expect(container.querySelector('[data-fixed-state]')).toBeNull()
    editor.undo()
    expect(scene().objects).toHaveLength(1)
  })
})

// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The fixed camera's side panel (docs/spec/fly-through.md, 13.8).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { editor } from '../../../store/editorStore.svelte'
import type { FixedFlyThrough } from '../../../types-fly-through'
import { createDocument, createShape } from '../../../utils/factory'
import { pickColour } from '../../../../tests/color'
import { stubBrowser } from '../../test-editor'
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

/** the canvas under Fly-through mode's surface: its page at half size, 100 px in from the left */
function canvas(pageHeight = 540) {
  const at = (x: number, width: number, height: number) => () => new DOMRect(x, 0, width, height)
  const [viewport, shell, surface] = [0, 1, 2].map(() => document.createElement('div'))
  viewport!.className = 'artboard-viewport'
  shell!.className = 'artboard-page-shell'
  surface!.setAttribute('data-fly-through-canvas', '')
  viewport!.getBoundingClientRect = at(0, 1200, 600)
  shell!.getBoundingClientRect = at(100, 960, pageHeight)
  viewport!.append(shell!)
  document.body.append(viewport!, surface!)
}

beforeAll(stubBrowser)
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
    await pickColour(container.querySelector('[data-fixed-colour]')!, 'Red')
    expect(Object.values(scene().objects![0]!.states!.a!)).toContain('#ff0000')
    const past = editor.past.length
    await fireEvent.click(container.querySelector('[data-fixed-remove]')!)
    expect(scene().objects ?? []).toHaveLength(0)
    expect(editor.past.length).toBe(past + 1)
    expect(container.querySelector('[data-fixed-state]')).toBeNull()
    editor.undo()
    expect(scene().objects).toHaveLength(1)
  })

  it('dragging a scene object on the canvas moves, resizes and turns it there, one undo step each', async () => {
    canvas()
    editor.mapDocument((d) => {
      ;(d.flyThrough as FixedFlyThrough).objects = [
        { element: { ...createShape(), id: 'sun', x: 0, y: 0, width: 100, height: 100 } },
        { element: { ...createShape(), id: 'moon', x: 600, y: 200, width: 200, height: 100 } },
      ]
    })
    const { container } = render(Panel, { props: { target: {}, stop: 'a' } })
    flushSync()
    const box = document.querySelector<HTMLElement>('[data-fixed-box="moon"]')!
    expect([box.style.left, box.style.top, box.style.width]).toEqual(['400px', '100px', '100px'])
    expect(document.querySelector('[data-fixed-frame]')).toBeNull()

    const drag = async (from: Element, [x, y]: number[], [toX, toY]: number[]) => {
      const past = editor.past.length
      await fireEvent.pointerDown(from, { button: 0, clientX: x, clientY: y })
      await fireEvent.pointerMove(window, { clientX: (x! + toX!) / 2, clientY: (y! + toY!) / 2 })
      await fireEvent.pointerMove(window, { clientX: toX, clientY: toY })
      await fireEvent.pointerUp(window, { clientX: toX, clientY: toY })
      expect(editor.past.length).toBe(past + 1)
      return scene().objects![1]!.states!.a!
    }
    expect(await drag(box, [450, 125], [500, 145])).toMatchObject({ x: 700, y: 240, width: 200 })
    expect(container.querySelector('[data-fixed-pick="moon"]')!.getAttribute('aria-selected')).toBe(
      'true',
    )
    // the page's px are half the scene's: the corner goes from 900, 340 to 1000, 440
    const corner = document.querySelector('[data-fixed-frame] [data-handle="se"]')!
    expect(await drag(corner, [550, 170], [600, 220])).toMatchObject({
      x: 700,
      y: 240,
      width: 300,
      height: 200,
    })
    // about its middle, 850, 340: from below it to its left
    const turn = document.querySelector('[data-fixed-turn]')!
    expect(await drag(turn, [525, 250], [425, 170])).toMatchObject({ rotation: 90, width: 300 })
    expect(scene().objects![0]!.states).toBeUndefined()

    await fireEvent.keyDown(document.querySelector('[data-fixed-box="moon"]')!, { key: 'Delete' })
    expect(scene().objects!.map((o) => o.element.id)).toEqual(['sun'])
  })

  it('a move at a stop keeps the colour an earlier stop gave the object, on a page taller than the frame too', async () => {
    canvas(2160)
    editor.mapDocument((d) => {
      ;(d.flyThrough as FixedFlyThrough).objects = [
        {
          element: { ...createShape(), id: 'sun', x: 0, y: 0, width: 100, height: 100 },
          states: { a: { x: 600, y: 200, fill: '#ff0000' } },
        },
      ]
    })
    editor.setPageIndex(1)
    render(Panel, { props: { target: {}, stop: 'b' } })
    flushSync()
    const box = document.querySelector<HTMLElement>('[data-fixed-box="sun"]')!
    expect([box.style.left, box.style.top, box.style.width]).toEqual(['400px', '100px', '50px'])
    await fireEvent.pointerDown(box, { button: 0, clientX: 420, clientY: 120 })
    await fireEvent.pointerMove(window, { clientX: 470, clientY: 120 })
    await fireEvent.pointerUp(window, { clientX: 470, clientY: 120 })
    expect(scene().objects![0]!.states!.b).toMatchObject({ x: 700, y: 200, fill: '#ff0000' })
  })

  it('a turn the other way round is kept as one, past 0° and past a whole turn', async () => {
    canvas()
    editor.mapDocument((d) => {
      ;(d.flyThrough as FixedFlyThrough).objects = [
        { element: { ...createShape(), id: 'sun', x: 0, y: 0, width: 200, height: 200 } },
      ]
    })
    const { container } = render(Panel, { props: { target: {}, stop: 'b' } })
    await fireEvent.click(container.querySelector('[data-fixed-pick="sun"]')!)
    // its middle on the screen is 150, 50; `deg` is the pointer's own angle from there
    const at = (deg: number) => {
      const a = (deg * Math.PI) / 180
      return { clientX: 150 + 100 * Math.cos(a), clientY: 50 + 100 * Math.sin(a) }
    }
    const turnTo = async (...degrees: number[]) => {
      const handle = document.querySelector('[data-fixed-turn]')!
      await fireEvent.pointerDown(handle, { button: 0, ...at(90) })
      for (const deg of degrees) await fireEvent.pointerMove(window, at(90 + deg))
      await fireEvent.pointerUp(window, at(90 + degrees.at(-1)!))
      return scene().objects![0]!.states!.b!.rotation
    }
    expect(await turnTo(-8, -15)).toBe(-15)
    expect(await turnTo(-90, -180, -270, -360)).toBe(-375)
  })

  it('an object that is transparent at a stop lets the pointer through to the one under it', () => {
    canvas()
    editor.mapDocument((d) => {
      ;(d.flyThrough as FixedFlyThrough).objects = ['under', 'over'].map((id) => ({
        element: { ...createShape(), id, x: 0, y: 0, width: 100, height: 100 },
        ...(id === 'over' ? { states: { b: { opacity: 0 } } } : {}),
      }))
    })
    render(Panel, { props: { target: {}, stop: 'b' } })
    flushSync()
    const takes = (id: string) =>
      document.querySelector<HTMLElement>(`[data-fixed-box="${id}"]`)!.style.pointerEvents
    expect([takes('under'), takes('over')]).toEqual(['', 'none'])
  })
})

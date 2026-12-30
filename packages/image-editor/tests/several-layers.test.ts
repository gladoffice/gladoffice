// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Several layers chosen at once (docs/spec/image-editor.md, Layer model › Several layers).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { mover } from '../src/editor/canvas'
import { severalBounds } from '../src/editor/several'
import { addMask, groupLayer, install } from '../src/layers/model'
import { range } from '../src/layers/several'
import { adjust } from '../src/packs/adjust'
import { layers as layerKeys } from '../src/packs/layers'
import { warp } from '../src/packs/warp'
import {
  at,
  boxMask,
  clickMenu,
  found,
  mountEditor,
  openSubmenu,
  press,
  solid,
  stubBrowser,
} from './harness'
import { pick } from './pick'

beforeEach(() => {
  stubBrowser()
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
})
afterEach(async () => {
  await vi.dynamicImportSettled()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const RED = [255, 0, 0, 255]
const BLUE = [0, 0, 255, 255]
const GREEN = [0, 255, 0, 255]
type Box = [number, number, number, number]
function block([x0, y0, x1, y1]: Box, color: number[]) {
  const p = solid(40, 30, [0, 0, 0, 0])
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) p.data.set(color, (y * 40 + x) * 4)
  return p
}
/** white, then red at 4–10 × 4–10, blue at 20–26 × 12–18 and green at 30–34 × 20–24 (active) */
function picture() {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  doc.addLayer(block([4, 4, 10, 10], RED), 'red')
  doc.addLayer(block([20, 12, 26, 18], BLUE), 'blue')
  doc.addLayer(block([30, 20, 34, 24], GREEN), 'green')
  return doc
}
const names = (doc: PictureDoc) => (doc.several ?? [doc.layers[doc.active]!]).map((l) => l.name)
const steps = (doc: PictureDoc) =>
  doc.history.steps.slice(3, doc.history.position).map((s) => s.label)
const pixel = (doc: PictureDoc, name: string, x: number, y: number) =>
  at(doc.layers.find((l) => l.name === name)!.pixels, x, y)

type Editor = ReturnType<typeof mountEditor>
const name = ({ root }: Editor, i: number) =>
  root.querySelector<HTMLElement>(`[data-pe-layer="${i}"] .pe-layer-name`)!
/** the layers at `list` chosen in the panel, the first by a click */
async function choose(editor: Editor, ...list: number[]) {
  await found(editor.$, `[data-pe-layer="${list[0]}"] .pe-layer-name`)
  for (const [n, i] of list.entries()) {
    await fireEvent.click(name(editor, i), n ? { ctrlKey: true } : {})
    await waitFor(() => expect(editor.doc.several?.length ?? 1).toBe(n + 1))
  }
}
async function moveTool() {
  await press('v')
  await waitFor(() => expect(mover.code).toBeDefined(), { timeout: 10_000 })
}
/** the 40 × 30 picture sits at (180, 135) at 100 % */
async function drag({ $ }: Editor, from: number[], to: number[], init = {}) {
  const canvas = $('[data-pe-canvas]')!
  const point = ([x, y]: number[]) => ({
    clientX: 180 + x!,
    clientY: 135 + y!,
    pointerId: 1,
    ...init,
  })
  await fireEvent.pointerDown(canvas, { ...point(from), button: 0, buttons: 1 })
  if (from !== to) await fireEvent.pointerMove(canvas, { ...point(to), buttons: 1 })
  await fireEvent.pointerUp(canvas, { ...point(to), button: 0 })
}

describe('several layers: choosing', () => {
  it('Ctrl/⌘-click adds a layer or takes it out, Shift-click chooses a range', async () => {
    const editor = mountEditor({ doc: picture() })
    const { doc, $ } = editor
    await choose(editor, 1, 3)
    expect(names(doc)).toEqual(['red', 'green'])
    expect(doc.active).toBe(3)
    const list = $('[data-pe-layer="1"]')!.parentElement!
    expect(list.getAttribute('role')).toBe('grid')
    expect(list.getAttribute('aria-multiselectable')).toBe('true')
    const chosen = () =>
      [...list.querySelectorAll('[role="row"]')].map((r) => r.getAttribute('aria-selected'))
    expect(chosen()).toEqual(['true', 'false', 'true', 'false'])
    // the active one taken out: the other is active and alone, and the last one stays
    await fireEvent.click(name(editor, 3), { metaKey: true })
    await waitFor(() => expect(doc.active).toBe(1))
    expect(names(doc)).toEqual(['red'])
    await fireEvent.click(name(editor, 1), { ctrlKey: true })
    expect(names(doc)).toEqual(['red'])
    // Shift measures from the active layer each time
    await fireEvent.click(name(editor, 3), { shiftKey: true })
    await waitFor(() => expect(names(doc)).toEqual(['red', 'blue', 'green']))
    expect(doc.active).toBe(1)
    await fireEvent.click(name(editor, 0), { shiftKey: true })
    await waitFor(() => expect(names(doc)).toEqual(['Background', 'red']))
    await fireEvent.click(name(editor, 2))
    expect(names(doc)).toEqual(['blue'])
    expect(steps(doc)).toEqual([])
  })

  it('a held finger adds a layer or takes it out, and a tap does while several are chosen', async () => {
    // the simple list, then the full one
    for (const full of [false, true]) {
      const doc = picture()
      if (full) {
        install(doc)
        addMask(doc)
      }
      const editor = mountEditor({ doc })
      const { $ } = editor
      await found($, full ? '[data-pe-full-layers]' : '[data-pe-layer="1"]')
      const thumb = (i: number) => $(`[data-pe-layer="${i}"] [data-pe-layer-thumb]`)!
      const at = (type: string, clientY = 5) => ({ pointerType: type, clientX: 5, clientY })
      const down = (el: Element, type = 'touch') => fireEvent.pointerDown(el, at(type))
      const up = async (el: Element, type = 'touch') => {
        await fireEvent.pointerUp(el, at(type))
        await fireEvent.click(el, { detail: 1 })
      }
      const tap = async (el: Element, type = 'touch') => {
        await down(el, type)
        await up(el, type)
      }
      const are = (...list: string[]) => waitFor(() => expect(names(doc)).toEqual(list))
      const held = () => new Promise((done) => setTimeout(done, 600))

      await tap(name(editor, 1))
      await are('red')
      await down(name(editor, 3))
      await are('red', 'green')
      await up(name(editor, 3))
      await are('red', 'green')
      await tap(thumb(2))
      await are('red', 'blue', 'green')
      // held again: out
      await down(thumb(3))
      await are('red', 'blue')
      await up(thumb(3))
      await are('red', 'blue')
      // a finger that moves scrolls
      await down(name(editor, 3))
      await fireEvent.pointerMove(name(editor, 3), at('touch', 40))
      await held()
      await fireEvent.pointerCancel(name(editor, 3), at('touch', 40))
      await are('red', 'blue')
      // Android's menu may come before the hold ends: the layer once, and no menu
      await down(name(editor, 3))
      expect(await fireEvent.contextMenu(name(editor, 3))).toBe(false)
      await are('red', 'blue', 'green')
      await held()
      await are('red', 'blue', 'green')
      // the eye is no part of it
      await tap($('[data-pe-layer="0"] .pe-eye')!)
      await waitFor(() => expect(doc.layers[0]!.visible).toBe(false))
      await are('red', 'blue', 'green')
      // with one left a tap chooses one again
      await tap(name(editor, 3))
      await are('red', 'blue')
      await tap(name(editor, 2))
      await are('red')
      await tap(name(editor, 2))
      await are('blue')
      // the mouse and the pen as before, and the keyboard's click after a finger
      for (const type of ['mouse', 'pen']) {
        await choose(editor, 1, 3)
        await down(name(editor, 2), type)
        await held()
        await are('red', 'green')
        expect(await fireEvent.contextMenu(name(editor, 2))).toBe(true)
        await up(name(editor, 2), type)
        await are('blue')
      }
      await down(name(editor, 3))
      await are('blue', 'green')
      await fireEvent.click(name(editor, 1), { detail: 0 })
      await are('red')
      editor.unmount()
    }
  })

  it('arrows with Shift choose rows once the keyboard brought the focus', async () => {
    const editor = mountEditor({ doc: picture() })
    const { doc } = editor
    await choose(editor, 1)
    name(editor, 1).focus()
    await fireEvent.keyDown(name(editor, 1), { key: 'ArrowUp' })
    await waitFor(() => expect(names(doc)).toEqual(['blue']))
    expect(document.activeElement).toBe(name(editor, 2))
    await fireEvent.keyDown(name(editor, 2), { key: 'ArrowDown', shiftKey: true })
    await waitFor(() => expect(names(doc)).toEqual(['red', 'blue']))
    await fireEvent.keyDown(name(editor, 1), { key: 'ArrowDown', shiftKey: true })
    await waitFor(() => expect(names(doc)).toEqual(['Background', 'red', 'blue']))
    expect(doc.active).toBe(2)
    // after a click the arrows are the Move tool's again
    await moveTool()
    await fireEvent.pointerDown(name(editor, 2))
    await fireEvent.click(name(editor, 2))
    await press('ArrowRight', {}, name(editor, 2))
    await waitFor(() => expect(steps(doc)).toEqual(['move']))
  })

  it('another active layer ends the choice, and undo brings it back', async () => {
    const editor = mountEditor({ doc: picture() })
    const { doc, edit } = editor
    await choose(editor, 1, 2)
    await edit(() => doc.addLayer(solid(40, 30, [0, 0, 0, 0]), 'new'))
    expect(doc.several).toBeNull()
    await edit(() => doc.undo())
    expect(names(doc)).toEqual(['red', 'blue'])
    // nor does it come back when the new layer is deleted
    await choose(editor, 2, 3)
    await edit(() => doc.addLayer(solid(40, 30, [0, 0, 0, 0]), 'new'))
    await edit(() => doc.removeLayer())
    expect(doc.layers[doc.active]!.name).toBe('green')
    expect(doc.several).toBeNull()
  })

  it('a range starts at the folded group of the active layer', () => {
    const doc = picture()
    install(doc)
    doc.active = 1
    groupLayer(doc, 'Group')
    doc.layers.find((l) => l.kind === 'group')!.folded = true
    doc.active = 1
    range(doc, doc.layers.at(-1)!)
    expect(names(doc)).toEqual(['Group', 'blue', 'green'])
  })
})

describe('several layers: Move', () => {
  it('Shift-click with Move adds a layer and a drag moves all in one undo step', async () => {
    const editor = mountEditor({ doc: picture() })
    const { doc, edit } = editor
    await moveTool()
    await drag(editor, [5, 5], [5, 5])
    await drag(editor, [22, 14], [22, 14], { shiftKey: true })
    expect(names(doc)).toEqual(['red', 'blue'])
    await drag(editor, [5, 5], [8, 7])
    expect(steps(doc)).toEqual(['move'])
    expect(pixel(doc, 'red', 7, 6)).toEqual(RED)
    expect(pixel(doc, 'red', 5, 5)[3]).toBe(0)
    expect(pixel(doc, 'blue', 28, 19)).toEqual(BLUE)
    expect(pixel(doc, 'green', 30, 20)).toEqual(GREEN)
    await edit(() => doc.undo())
    expect(pixel(doc, 'red', 5, 5)).toEqual(RED)
    expect(pixel(doc, 'blue', 20, 12)).toEqual(BLUE)
    // Shift-click on a chosen one takes it out
    await drag(editor, [22, 14], [22, 14], { shiftKey: true })
    expect(names(doc)).toEqual(['red'])
  })

  it('a click on a chosen layer chooses it alone, a drag from it moves all', async () => {
    const editor = mountEditor({ doc: picture() })
    const { doc } = editor
    await moveTool()
    await choose(editor, 1, 2)
    await drag(editor, [5, 5], [6, 5])
    expect(names(doc)).toEqual(['red', 'blue'])
    expect(pixel(doc, 'blue', 26, 14)).toEqual(BLUE)
    await drag(editor, [7, 5], [7, 5])
    expect(names(doc)).toEqual(['red'])
  })

  it('Auto-select group moves the group', async () => {
    const doc = picture()
    install(doc)
    groupLayer(doc, 'Group', 1)
    const editor = mountEditor({ doc })
    await moveTool()
    const option = await found<HTMLInputElement>(editor.$, '[data-pe-auto-group]')
    await fireEvent.click(option)
    await drag(editor, [5, 5], [9, 5])
    expect(doc.layers[doc.active]!.name).toBe('Group')
    expect(pixel(doc, 'red', 13, 5)).toEqual(RED)
    // a layer in no group is picked itself
    await drag(editor, [22, 14], [22, 14])
    expect(names(doc)).toEqual(['blue'])
  })

  it('a run of nudges moves all in one undo step', async () => {
    const editor = mountEditor({ doc: picture() })
    const { doc } = editor
    await moveTool()
    await choose(editor, 1, 2)
    for (let n = 0; n < 3; n++) await press('ArrowRight')
    await waitFor(() => expect(pixel(doc, 'blue', 28, 14)).toEqual(BLUE))
    expect(pixel(doc, 'red', 12, 5)).toEqual(RED)
    expect(steps(doc)).toEqual(['move'])
  })

  it('the free transform scales all about their common box', async () => {
    const editor = mountEditor({ doc: picture() })
    const { doc, $ } = editor
    await moveTool()
    await choose(editor, 1, 2)
    // the flip of the box 4–26 × 4–18: red goes to the right end, blue to the left
    await fireEvent.click(await found($, '[data-pe-flip-h]'))
    await press('Enter')
    expect(steps(doc)).toEqual(['freeTransform'])
    expect(pixel(doc, 'red', 20, 4)).toEqual(RED)
    expect(pixel(doc, 'red', 25, 9)).toEqual(RED)
    expect(pixel(doc, 'blue', 4, 12)).toEqual(BLUE)
    expect(pixel(doc, 'blue', 9, 17)).toEqual(BLUE)
  })

  it('an Alt-drag moves copies, one undo step with them', async () => {
    const editor = mountEditor({ doc: picture() })
    const { doc, edit } = editor
    await moveTool()
    await choose(editor, 1, 2)
    await drag(editor, [5, 5], [5, 9], { altKey: true })
    expect(doc.layers.map((l) => l.name)).toEqual([
      'Background',
      'red',
      'red',
      'blue',
      'blue',
      'green',
    ])
    expect(steps(doc)).toEqual(['duplicateLayer'])
    expect(at(doc.layers[1]!.pixels, 5, 5)).toEqual(RED)
    expect(at(doc.layers[2]!.pixels, 5, 13)).toEqual(RED)
    expect(at(doc.layers[4]!.pixels, 20, 21)).toEqual(BLUE)
    await edit(() => doc.undo())
    expect(doc.layers).toHaveLength(4)
    // the copy of a locked one goes along whole
    doc.layers[2]!.locked = true
    await drag(editor, [5, 5], [5, 9], { altKey: true })
    expect(at(doc.layers[2]!.pixels, 5, 13)).toEqual(RED)
    expect(at(doc.layers[4]!.pixels, 25, 21)).toEqual(BLUE)
  })

  it('a hidden layer that moves too is in the frame', async () => {
    const doc = picture()
    doc.layers[2]!.visible = false
    const editor = mountEditor({ doc })
    await moveTool()
    await choose(editor, 1, 2)
    expect(severalBounds(doc)).toEqual([4, 4, 26, 18])
  })

  it('a selection leaves a shape it does not touch, and asks before it cuts one', async () => {
    const doc = picture()
    const shape = (doc.layers[2]!.shape = {} as NonNullable<(typeof doc.layers)[2]['shape']>)
    doc.selection = boxMask(40, 30, [4, 4, 6, 6])
    const editor = mountEditor({ doc })
    await moveTool()
    await choose(editor, 1, 2)
    await drag(editor, [5, 5], [5, 9])
    expect(pixel(doc, 'red', 5, 9)).toEqual(RED)
    expect(doc.layers[2]!.shape).toBe(shape)
    await editor.edit(() => (doc.selection = boxMask(40, 30, [4, 4, 22, 16])))
    await drag(editor, [5, 5], [5, 9])
    await waitFor(() => expect(document.body.textContent).toContain('must be rasterized'))
    expect(steps(doc)).toEqual(['move'])
  })

  it('locked layers stay put', async () => {
    const doc = picture()
    doc.layers[2]!.locked = true
    const editor = mountEditor({ doc, packs: [layerKeys] })
    await moveTool()
    await choose(editor, 1, 2)
    await drag(editor, [5, 5], [8, 5])
    expect(pixel(doc, 'red', 12, 5)).toEqual(RED)
    expect(pixel(doc, 'blue', 20, 14)).toEqual(BLUE)
    expect(editor.root.textContent).toContain('The layer is locked.')
    await fireEvent.click(editor.$('[data-command="image.layers.delete"]')!)
    await waitFor(() =>
      expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'blue', 'green']),
    )
    // Group too: blue does not leave its place
    await choose(editor, 1, 2)
    await press('g', { ctrlKey: true })
    await waitFor(() => expect(doc.layers).toHaveLength(4))
    expect(doc.layers.map((l) => !!l.parent)).toEqual([false, false, true, false])
  })

  it('Align and Distribute move the chosen layers', async () => {
    const editor = mountEditor({ doc: picture() })
    const { doc, $ } = editor
    await moveTool()
    await choose(editor, 1, 2)
    const distribute = await found($, '[data-pe-distribute="horizontal"]')
    expect(distribute.hasAttribute('disabled')).toBe(true)
    // to the box round them, not to the canvas
    await fireEvent.click($('[data-pe-align="top"]')!)
    await waitFor(() => expect(pixel(doc, 'blue', 20, 4)).toEqual(BLUE))
    expect(pixel(doc, 'red', 4, 4)).toEqual(RED)
    await fireEvent.click(name(editor, 3), { ctrlKey: true })
    await waitFor(() => expect(distribute.hasAttribute('disabled')).toBe(false))
    await fireEvent.click(distribute)
    // red 4–10, green 30–34: blue's 6 px in the middle of the 20 between, at 17–23
    await waitFor(() => expect(pixel(doc, 'blue', 17, 4)).toEqual(BLUE))
    expect(pixel(doc, 'blue', 23, 4)[3]).toBe(0)
    expect(steps(doc)).toEqual(['move', 'move'])
  })
})

describe('several layers: commands', () => {
  it('delete, duplicate, group, hide, opacity and blend act on all in one undo step', async () => {
    const editor = mountEditor({ doc: picture(), packs: [layerKeys] })
    const { doc, $, edit } = editor
    await choose(editor, 1, 3)
    const both = () => doc.layers.filter((l) => l.name === 'red' || l.name === 'green')
    await fireEvent.click($('[data-pe-layer="1"] .pe-eye')!)
    await waitFor(() => expect(both().map((l) => l.visible)).toEqual([false, false]))
    // a row outside the choice is alone
    await fireEvent.click($('[data-pe-layer="2"] .pe-eye')!)
    await waitFor(() => expect(doc.layers[2]!.visible).toBe(false))
    expect(steps(doc)).toEqual(['stepLayerVisibility', 'stepLayerVisibility'])
    await press('h')
    await press('5')
    await waitFor(() => expect(both().map((l) => l.opacity)).toEqual([0.5, 0.5]))
    pick($('[data-pe-blend]')!, 'multiply')
    await waitFor(() => expect(both().map((l) => l.blend)).toEqual(['multiply', 'multiply']))
    await fireEvent.click($('[data-command="image.layers.duplicate"]')!)
    await waitFor(() => expect(doc.layers).toHaveLength(6))
    expect(names(doc)).toEqual(['red', 'green'])
    await edit(() => doc.undo())
    expect(doc.layers).toHaveLength(4)
    await press('j', { ctrlKey: true })
    await waitFor(() => expect(doc.layers).toHaveLength(6))
    await edit(() => doc.undo())
    await press('g', { ctrlKey: true })
    await waitFor(() => expect(doc.layers).toHaveLength(5))
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'blue', 'red', 'green', 'Group 1'])
    expect(both().every((l) => l.parent === doc.layers[4]!.id)).toBe(true)
    await edit(() => doc.undo())
    expect(names(doc)).toEqual(['red', 'green'])
    await fireEvent.click($('[data-command="image.layers.delete"]')!)
    await waitFor(() => expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'blue']))
    await edit(() => doc.undo())
    expect(doc.layers).toHaveLength(4)
    expect(steps(doc)).toEqual([
      'stepLayerVisibility',
      'stepLayerVisibility',
      'stepLayerOpacity',
      'blendMode',
    ])
  })

  it('what is for one layer is disabled', async () => {
    const editor = mountEditor({ doc: picture(), packs: [adjust, layerKeys, warp] })
    const { doc, $ } = editor
    await choose(editor, 1, 2)
    for (const id of ['move-up', 'move-down', 'merge-down', 'mask', 'style'])
      expect($(`[data-command="image.layers.${id}"]`)!.hasAttribute('disabled'), id).toBe(true)
    await press('e', { ctrlKey: true })
    await press('i', { ctrlKey: true })
    await moveTool()
    expect((await found($, '[data-pe-mode="meshWarp"]')).hasAttribute('disabled')).toBe(true)
    await clickMenu($, 'image')
    expect($('[data-pe-remove-background]')!.getAttribute('aria-disabled') ?? 'true').toBe('true')
    await openSubmenu($, 'adjustments')
    const levels = await found<HTMLButtonElement>($, '[data-pe-command-levels]')
    expect(levels.disabled || levels.getAttribute('aria-disabled') === 'true').toBe(true)
    expect(steps(doc)).toEqual([])
  })
})

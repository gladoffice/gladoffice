// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The layer lock (docs/spec/image-editor.md, Layer model › Lock): Photoshop's Lock all.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LockedLayerError, PictureDoc } from '../src/doc'
import { blank } from '../src/pixels'
import * as model from '../src/layers/model'
import { at, found, mountEditor, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

function twoLayers(): PictureDoc {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  doc.addLayer(solid(40, 30, [255, 0, 0, 255]), 'Top')
  return doc
}

describe('layer lock', () => {
  it('a locked layer refuses a pixel edit, delete, merge and opacity and says so', () => {
    const doc = twoLayers()
    const refused = vi.fn()
    doc.onLocked = refused
    doc.setLayer(1, { locked: true })
    const steps = doc.history.steps.length
    doc.edit('stepFill', (p) => p.data.fill(0))
    expect(at(doc.layers[1]!.pixels, 5, 5)).toEqual([255, 0, 0, 255])
    expect(() => doc.begin('brush')).toThrow(LockedLayerError)
    doc.removeLayer(1)
    doc.mergeDown(1)
    doc.setLayer(1, { opacity: 0.5 })
    expect(doc.layers).toHaveLength(2)
    expect(doc.layers[1]!.opacity).toBe(1)
    expect(doc.history.steps.length).toBe(steps)
    expect(refused).toHaveBeenCalledTimes(5)
    // merging another layer down into it is refused too
    doc.addLayer(solid(40, 30, [0, 0, 255, 255]), 'Blue')
    doc.mergeDown(2)
    expect(doc.layers).toHaveLength(3)
    // hiding, renaming and moving it in the stack still work
    doc.setLayer(1, { visible: false })
    doc.setLayer(1, { name: 'Kept' })
    doc.moveLayer(1, 2)
    expect(doc.layers[2]!.name).toBe('Kept')
    // the layer model's operations refuse too
    model.setBlend(doc, 2, 'multiply')
    expect(doc.layers[2]!.blend).toBeUndefined()
  })

  it('lock is one undo step and a duplicate is unlocked', () => {
    const doc = twoLayers()
    doc.setLayer(1, { locked: true })
    expect(doc.history.steps.at(-1)!.label).toBe('stepLayerLock')
    doc.undo()
    expect(doc.layers[1]!.locked).toBeFalsy()
    doc.redo()
    expect(doc.layers[1]!.locked).toBe(true)
    expect(doc.duplicateLayer(1).locked).toBeUndefined()
    // in the layer model too
    model.install(doc)
    model.addMask(doc, 0)
    expect(doc.advanced).toBe(true)
    expect(doc.duplicateLayer(1).locked).toBeUndefined()
  })

  it('a layer in a locked group is locked', () => {
    const doc = twoLayers()
    model.install(doc)
    doc.active = 1
    model.groupLayer(doc, 'Group')
    const group = doc.layers.findIndex((l) => l.kind === 'group')
    doc.setLayer(group, { locked: true })
    const inside = doc.layers.findIndex((l) => l.name === 'Top')
    doc.active = inside
    expect(doc.lockedLayer()).toBe(true)
    doc.edit('stepFill', (p) => p.data.fill(0))
    expect(at(doc.layers[inside]!.pixels, 5, 5)).toEqual([255, 0, 0, 255])
    // its mask is locked with it
    doc.setLayer(group, { locked: false })
    model.addMask(doc, inside)
    doc.setLayer(inside, { locked: true })
    expect(doc.lockedLayer(doc.layers[inside]!.mask)).toBe(true)
    expect(doc.lockedLayer(doc.layers[0])).toBe(false)
  })

  it('a locked layer refuses a brush stroke on the canvas', async () => {
    const doc = twoLayers()
    doc.setLayer(1, { locked: true })
    const steps = doc.history.steps.length
    const { $ } = mountEditor({ doc })
    const canvas = $('[data-pe-canvas]')!
    const mouse = { button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true }
    await fireEvent.pointerDown(canvas, { ...mouse, clientX: 190, clientY: 145 })
    await fireEvent.pointerMove(canvas, { ...mouse, clientX: 200, clientY: 145 })
    await fireEvent.pointerUp(canvas, { ...mouse, clientX: 200, clientY: 145 })
    expect(at(doc.layers[1]!.pixels, 15, 10)).toEqual([255, 0, 0, 255])
    expect(doc.history.steps.length).toBe(steps)
    await waitFor(() => expect($('[role="status"]')!.textContent).toContain('The layer is locked.'))
    // the row's lock shows it is locked, and a click unlocks it in one step
    const lock = await found<HTMLButtonElement>($, '[data-pe-layer="1"] [data-pe-lock]')!
    expect(lock.getAttribute('aria-pressed')).toBe('true')
    await fireEvent.click(lock)
    expect(doc.layers[1]!.locked).toBe(false)
    expect(doc.history.steps.at(-1)!.label).toBe('stepLayerLock')
  })

  it('PSD keeps the layer lock', async () => {
    const { decodePsd, encodePsd } = await import('../src/formats/psd')
    const back = decodePsd(
      encodePsd(
        [
          { name: 'Back', visible: true, opacity: 1, pixels: solid(8, 4, [255, 255, 255, 255]) },
          {
            name: 'Locked',
            visible: true,
            opacity: 1,
            pixels: solid(8, 4, [255, 0, 0, 255]),
            locked: true,
          },
        ],
        8,
        4,
        blank(8, 4),
      ),
    )
    expect(back.layers.map((l) => Boolean(l.locked))).toEqual([false, true])
  })
})

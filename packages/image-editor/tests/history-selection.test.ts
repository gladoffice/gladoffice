// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The selection is part of the history (docs/spec/image-editor.md, Selection tools): undo and
// redo bring the outline back with the pixels; a selection change alone is a step of its own.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyImageOps } from '../src/agent'
import { PictureDoc } from '../src/doc'
import { select2 } from '../src/packs/select2'
import { boxMask, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const mask = (w: number, h: number, box: number[]) => boxMask(w, h, box)

describe('the selection in the history', () => {
  it('undo and redo of a batch bring back its selection, active layer and paint target', async () => {
    const doc = new PictureDoc(8, 8, solid(8, 8, [0, 0, 0, 255]))
    doc.addLayer(solid(8, 8, [9, 9, 9, 255]), 'top')
    const first = mask(8, 8, [0, 0, 2, 2])
    doc.selection = first
    doc.selectionStep('selectRect')
    const place = () => [doc.width, doc.selection, doc.active, doc.target]
    // a crop drops the selection and the batch then makes another one
    const result = await applyImageOps(doc, [
      { op: 'crop', x: 0, y: 0, width: 4, height: 4 },
      { op: 'selectRect', x: 1, y: 1, width: 2, height: 2 },
      { op: 'addMask', layer: 0 },
    ])
    expect(result).not.toHaveProperty('failure')
    const after = place()
    expect(after.slice(2)).toEqual([0, 'pixels'])
    doc.undo()
    expect(place()).toEqual([8, first, 1, 'pixels'])
    doc.redo()
    // the next stroke paints the layer, as after the batch, not its mask
    expect(place()).toEqual(after)
  })

  it("a batch's selection alone is no step, and the next step's undo keeps it", async () => {
    const doc = new PictureDoc(8, 8, solid(8, 8, [0, 0, 0, 255]))
    await applyImageOps(doc, [{ op: 'selectRect', x: 1, y: 1, width: 2, height: 2 }])
    const selection = doc.selection
    expect(selection).not.toBeNull()
    expect(doc.history.size).toBe(0)
    await applyImageOps(doc, [{ op: 'crop', x: 0, y: 0, width: 4, height: 4 }])
    doc.undo()
    expect(doc.selection).toBe(selection)
  })

  it('undoing a Move brings the selection back with the pixels', () => {
    const doc = new PictureDoc(8, 8, solid(8, 8, [0, 0, 0, 255]))
    const before = mask(8, 8, [0, 0, 4, 4])
    doc.selection = before
    doc.selectionStep('selectRect')
    const moved = mask(8, 8, [2, 2, 6, 6])
    const e = doc.begin('move')!
    e.touchAll()
    doc.layer.pixels.data[0] = 9
    doc.selection = moved
    doc.commit(e)
    doc.undo()
    expect(doc.selection).toBe(before)
    expect(doc.layer.pixels.data[0]).toBe(0)
  })

  it('redo moves the selection again', () => {
    const doc = new PictureDoc(8, 8)
    doc.selection = mask(8, 8, [0, 0, 4, 4])
    doc.selectionStep('selectRect')
    const moved = mask(8, 8, [2, 2, 6, 6])
    const e = doc.begin('move')!
    e.touchAll()
    doc.layer.pixels.data[0] = 9
    doc.selection = moved
    doc.commit(e)
    doc.undo()
    doc.redo()
    expect(doc.selection).toBe(moved)
  })

  it('a new selection is its own step and undo brings back the previous one', () => {
    const doc = new PictureDoc(8, 8)
    const first = mask(8, 8, [0, 0, 2, 2])
    doc.selection = first
    doc.selectionStep('selectRect')
    doc.selection = mask(8, 8, [4, 4, 8, 8])
    doc.selectionStep('lasso')
    expect(doc.history.steps.map((s) => s.label)).toEqual(['selectRect', 'lasso'])
    doc.undo()
    expect(doc.selection).toBe(first)
    doc.undo()
    expect(doc.selection).toBeNull()
  })

  it('an unchanged selection records no step', () => {
    const doc = new PictureDoc(8, 8)
    expect(doc.selectionStep('deselect')).toBeNull()
    expect(doc.history.steps).toHaveLength(0)
  })

  it('a joined nudge run keeps the selection from before the run', () => {
    const doc = new PictureDoc(8, 8)
    const start = mask(8, 8, [0, 0, 2, 2])
    doc.selection = start
    doc.selectionStep('selectRect')
    doc.selection = mask(8, 8, [1, 0, 3, 2])
    const run = doc.selectionStep('nudgeOutline')
    doc.selection = mask(8, 8, [2, 0, 4, 2])
    const joined = doc.selectionStep('nudgeOutline', run)
    expect(doc.history.steps).toHaveLength(2)
    expect(joined?.selection?.[0]).toBe(start)
    doc.undo()
    expect(doc.selection).toBe(start)
  })
})

/** the 40 × 30 picture sits at (180, 135) at 100 %: a drag in picture pixels on the canvas, through `via` */
async function drag(
  canvas: HTMLElement,
  from: [number, number],
  to: [number, number],
  via: [number, number][] = [],
) {
  await fireEvent.pointerDown(canvas, {
    clientX: 180 + from[0],
    clientY: 135 + from[1],
    button: 0,
    buttons: 1,
    pointerId: 1,
  })
  for (const [x, y] of [...via, to])
    await fireEvent.pointerMove(canvas, {
      clientX: 180 + x,
      clientY: 135 + y,
      buttons: 1,
      pointerId: 1,
    })
  await fireEvent.pointerUp(canvas, {
    clientX: 180 + to[0],
    clientY: 135 + to[1],
    button: 0,
    pointerId: 1,
  })
}
const labels = (doc: PictureDoc) =>
  doc.history.steps.slice(0, doc.history.position).map((s) => s.label)

describe('the editor records selection steps', () => {
  it('Deselect is a step and undo selects again', async () => {
    const { doc } = mountEditor()
    await press('a', { ctrlKey: true })
    const all = doc.selection
    expect(all).not.toBeNull()
    await press('d', { ctrlKey: true })
    expect(labels(doc)).toEqual(['selectAll', 'deselect'])
    await press('z', { ctrlKey: true })
    expect(doc.selection).toBe(all)
  })

  it('Ctrl+Z and Ctrl+Y act with the focus on a Select, whose other keys stay its own', async () => {
    const { doc } = mountEditor()
    await press('a', { ctrlKey: true })
    const all = doc.selection
    await press('d', { ctrlKey: true })
    const select = document.createElement('button')
    select.setAttribute('role', 'combobox')
    document.querySelector('.pe-root')!.append(select)
    await press('z', { ctrlKey: true }, select)
    expect(doc.selection).toBe(all)
    await press('y', { ctrlKey: true }, select)
    expect(doc.selection).toBeNull()
    await press('a', { ctrlKey: true }, select)
    expect(doc.selection).toBeNull()
  })

  it('a drag of Quick selection is one step', async () => {
    const { doc, $ } = mountEditor({ packs: [select2] })
    await press('w')
    await vi.dynamicImportSettled()
    await waitFor(() => expect($('[data-pe-sample-all]')).not.toBeNull())
    await drag(
      $('[data-pe-canvas]')!,
      [5, 5],
      [20, 10],
      [
        [8, 6],
        [12, 8],
        [16, 9],
      ],
    )
    await waitFor(() => expect(labels(doc)).toEqual(['quickSelect']))
  })

  it('nudges of the outline join into one step', async () => {
    const { doc, $ } = mountEditor()
    await press('m')
    await drag($('[data-pe-canvas]')!, [2, 2], [10, 10])
    expect(labels(doc)).toEqual(['selectRect'])
    const start = doc.selection
    await press('ArrowRight')
    await press('ArrowRight')
    await press('ArrowDown')
    expect(labels(doc)).toEqual(['selectRect', 'nudgeOutline'])
    await press('z', { ctrlKey: true })
    expect(doc.selection).toBe(start)
  })

  it('select, move, undo: the outline comes back with the pixels', async () => {
    const { doc, $ } = mountEditor()
    await press('m')
    const canvas = $('[data-pe-canvas]')!
    await drag(canvas, [2, 2], [10, 10])
    const selected = doc.selection
    await press('v')
    await drag(canvas, [5, 5], [25, 15])
    expect(labels(doc)).toEqual(['selectRect', 'move'])
    expect(doc.selection).not.toBe(selected)
    await press('z', { ctrlKey: true })
    expect(doc.selection).toBe(selected)
    await press('Z', { ctrlKey: true, shiftKey: true })
    expect(doc.selection).not.toBe(selected)
  })
})

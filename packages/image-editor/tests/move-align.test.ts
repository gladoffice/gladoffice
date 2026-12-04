// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Move tool's Align buttons (docs/spec/image-editor.md, Tools › Move, Align).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { alignOffset } from '../src/editor/align'
import { at, boxMask, found, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(() => {
  stubBrowser()
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0))
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const RED = [255, 0, 0, 255]
const CLEAR = [0, 0, 0, 0]
const labels = (doc: PictureDoc) =>
  doc.history.steps.slice(1, doc.history.position).map((s) => s.label)

/** a white 40 × 30 picture with a red 6 × 4 block at 4–10 × 4–8 on the layer above (active) */
function picture() {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  const red = solid(40, 30, CLEAR)
  for (let y = 4; y < 8; y++) for (let x = 4; x < 10; x++) red.data.set(RED, (y * 40 + x) * 4)
  doc.addLayer(red, 'red')
  return doc
}

describe('Move: align', () => {
  it('the six alignments of a box to a target, in whole pixels', () => {
    const b = [4, 4, 10, 8] as [number, number, number, number]
    const t = [0, 0, 40, 30] as [number, number, number, number]
    expect(alignOffset('left', b, t)).toEqual([-4, 0])
    expect(alignOffset('hCenter', b, t)).toEqual([13, 0])
    expect(alignOffset('right', b, t)).toEqual([30, 0])
    expect(alignOffset('top', b, t)).toEqual([0, -4])
    expect(alignOffset('vCenter', b, t)).toEqual([0, 9])
    expect(alignOffset('bottom', b, t)).toEqual([0, 22])
  })

  it('Align horizontal centers centres the layer on the canvas in one undo step', async () => {
    const doc = picture()
    const { edit, $ } = mountEditor({ doc })
    await press('v')
    const button = await found($, '[data-pe-align="hCenter"]', 5000)
    expect(button.getAttribute('aria-label')).toBe('Align horizontal centers')
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false))
    await fireEvent.click(button)
    expect(labels(doc)).toEqual(['move'])
    // the block's 6 px now at 17–23, its rows kept
    expect(at(doc.layer.pixels, 17, 4)).toEqual(RED)
    expect(at(doc.layer.pixels, 22, 7)).toEqual(RED)
    expect(at(doc.layer.pixels, 5, 5)[3]).toBe(0)
    // aligned already: no step
    await fireEvent.click(button)
    expect(labels(doc)).toEqual(['move'])
    await edit(() => doc.undo())
    expect(at(doc.layer.pixels, 5, 5)).toEqual(RED)
  })

  it("with a selection the layer aligns to the selection's box, which stays", async () => {
    const doc = picture()
    const selection = boxMask(40, 30, [20, 10, 30, 20])
    doc.selection = selection
    const { $ } = mountEditor({ doc })
    await press('v')
    await fireEvent.click(await found($, '[data-pe-align="bottom"]', 5000))
    await fireEvent.click($('[data-pe-align="right"]')!)
    // the whole block moved, not only its selected part: 24–30 × 16–20
    expect(at(doc.layer.pixels, 24, 16)).toEqual(RED)
    expect(at(doc.layer.pixels, 29, 19)).toEqual(RED)
    expect(at(doc.layer.pixels, 5, 5)[3]).toBe(0)
    expect(doc.selection).toBe(selection)
    expect(labels(doc)).toEqual(['move', 'move'])
  })

  it('the buttons are disabled with nothing to align', async () => {
    const doc = picture()
    doc.addLayer(solid(40, 30, CLEAR), 'empty')
    const { $ } = mountEditor({ doc })
    await press('v')
    const button = await found($, '[data-pe-align="left"]', 5000)
    expect(button.hasAttribute('disabled')).toBe(true)
  })
})

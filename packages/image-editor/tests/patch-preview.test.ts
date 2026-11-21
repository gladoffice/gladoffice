// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Patch's preview (docs/spec/image-editor.md, Patch): the layer under the moved outline, built
// once per offset and cheaply, so a whole-picture selection keeps up with the pointer.
import { fireEvent } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { patchPreviewPixels, selectionRuns } from '../src/editor/canvas'
import { mountEditor, press, stubBrowser } from './harness'

const boxes = vi.hoisted(() => ({ count: 0 }))
vi.mock('../src/selection', async (actual) => {
  const real = await actual<typeof import('../src/selection')>()
  return {
    ...real,
    bounds: (...args: Parameters<typeof real.bounds>) => {
      boxes.count++
      return real.bounds(...args)
    },
  }
})

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** the preview pixel by pixel, as the spec says it */
function expected(
  { data, width, height }: { data: Uint8ClampedArray; width: number; height: number },
  selection: Uint8Array,
  [x0, y0, x1, y1]: readonly [number, number, number, number],
  dx: number,
  dy: number,
) {
  const w = x1 - x0
  const out = new Uint8ClampedArray(w * (y1 - y0) * 4)
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const m = selection[y * width + x]!
      if (!m) continue
      const sx = Math.min(width - 1, Math.max(0, x + dx))
      const sy = Math.min(height - 1, Math.max(0, y + dy))
      const from = (sy * width + sx) * 4
      const to = ((y - y0) * w + x - x0) * 4
      out.set(data.subarray(from, from + 3), to)
      out[to + 3] = (data[from + 3]! * m) / 255
    }
  return out
}

describe('Patch preview', () => {
  it('the Patch preview is the layer under the moved outline, clamped at the edges and faded by the selection', () => {
    const [width, height] = [23, 17]
    const data = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < data.length; i++) data[i] = (i * 37 + 11) % 256
    // runs of fully selected pixels, partly selected ones and holes
    const selection = new Uint8Array(width * height)
    for (let q = 0; q < selection.length; q++)
      selection[q] = q % 7 === 0 ? 0 : q % 5 === 0 ? 128 : 255
    const box = [2, 1, 21, 16] as const
    // and the whole picture, one long run a row
    const all = new Uint8Array(width * height).fill(255)
    for (const [dx, dy] of [
      [0, 0],
      [6, -3],
      [-9, 2],
    ] as const) {
      const whole = [0, 0, width, height] as const
      const out = new Uint8ClampedArray(width * height * 4)
      patchPreviewPixels(
        { width, height, data },
        all,
        { box: whole, ...selectionRuns(all, width, whole) },
        dx,
        dy,
        out,
      )
      expect([...out], `whole, offset ${dx}, ${dy}`).toEqual([
        ...expected({ width, height, data }, all, whole, dx, dy),
      ])
    }
    for (const [dx, dy] of [
      [0, 0],
      [5, 3],
      [-7, -4],
      [30, 0],
      [-30, 20],
      [3, -2],
    ] as const) {
      const out = new Uint8ClampedArray((box[2] - box[0]) * (box[3] - box[1]) * 4)
      patchPreviewPixels(
        { width, height, data },
        selection,
        { box, ...selectionRuns(selection, width, box) },
        dx,
        dy,
        out,
      )
      expect([...out], `offset ${dx}, ${dy}`).toEqual([
        ...expected({ width, height, data }, selection, box, dx, dy),
      ])
    }
  })

  it("the Patch preview finds the selection's box and runs once per selection, not at every offset", async () => {
    const { $ } = mountEditor()
    await press('j')
    await press('a', { ctrlKey: true })
    const canvas = $('[data-pe-canvas]')!
    await fireEvent.pointerDown(canvas, {
      clientX: 190,
      clientY: 145,
      button: 0,
      buttons: 1,
      pointerId: 1,
    })
    await fireEvent.pointerMove(canvas, { clientX: 192, clientY: 145, buttons: 1, pointerId: 1 })
    await new Promise((resolve) => setTimeout(resolve, 50))
    const first = boxes.count
    for (const x of [194, 196, 198, 200]) {
      await fireEvent.pointerMove(canvas, { clientX: x, clientY: 146, buttons: 1, pointerId: 1 })
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    expect(boxes.count).toBe(first)
    await fireEvent.keyDown(document.body, { key: 'Escape', bubbles: true })
  })
})

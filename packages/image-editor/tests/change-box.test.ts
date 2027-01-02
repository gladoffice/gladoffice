// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What the editor composites for a change (docs/spec/image-editor.md, A change draws only its
// own part).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { group } from '../src/doc-steps'
import { joined } from '../src/layers/several'
import { blank, type Pixels } from '../src/pixels'
import type { Box } from '../src/transform'
import { boxMask, mountEditor, solid, stubBrowser } from './harness'

const W = 640
const H = 512
const ALL: Box = [0, 0, W, H]
/** what was put on the canvas that has the picture's size */
let shown: Uint8ClampedArray

beforeEach(() => {
  stubBrowser()
  shown = new Uint8ClampedArray(W * H * 4)
  const contextOf = (canvas: HTMLCanvasElement) =>
    new Proxy(
      {},
      {
        get: (_, key) =>
          key !== 'putImageData'
            ? () => ({ data: new Uint8ClampedArray(4) })
            : ({ data, width, height }: Pixels, x: number, y: number) => {
                if (canvas.width !== W || canvas.height !== H) return
                for (let row = 0; row < height; row++)
                  shown.set(
                    data.subarray(row * width * 4, (row + 1) * width * 4),
                    ((y + row) * W + x) * 4,
                  )
              },
      },
    )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return contextOf(this)
  } as never)
})
afterEach(async () => {
  await vi.dynamicImportSettled()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** the editor on a picture of five layers, and the boxes composited since the last look */
function opened() {
  const doc = new PictureDoc(W, H, solid(W, H, [10, 20, 30, 255]))
  for (let i = 1; i < 5; i++) doc.addLayer(blank(W, H), `layer ${i}`)
  const mounted = mountEditor({ doc })
  const flattenBox = doc.flattenBox.bind(doc)
  let boxes: Box[] = []
  doc.flattenBox = (box) => {
    boxes.push([...box])
    return flattenBox(box)
  }
  const drawn = () => {
    const last = boxes
    boxes = []
    return last
  }
  return { doc, drawn, edit: mounted.edit, ctx: mounted.component.context() }
}
const fill = (doc: PictureDoc, [x0, y0, x1, y1]: Box, value: number) =>
  doc.edit(
    'brush',
    (p) => {
      for (let y = y0; y < y1; y++) p.data.fill(value, (y * W + x0) * 4, (y * W + x1) * 4)
    },
    doc.layer,
    [x0, y0, x1, y1],
  )
const same = (doc: PictureDoc) =>
  Buffer.compare(Buffer.from(shown.buffer), Buffer.from(doc.flatten().data.buffer)) === 0

describe('a change draws only its own part', () => {
  it('a stroke, its undo and its redo composite only the tiles it touched', async () => {
    const { doc, drawn, edit } = opened()
    await edit(() => fill(doc, [70, 130, 140, 190], 200))
    // the 64 px tiles that hold it
    const tiles: Box = [64, 128, 192, 192]
    expect(new Set(drawn().map(String))).toEqual(new Set([String(tiles)]))
    expect(same(doc)).toBe(true)
    await edit(() => doc.undo())
    expect(new Set(drawn().map(String))).toEqual(new Set([String(tiles)]))
    expect(same(doc)).toBe(true)
    await edit(() => doc.redo())
    expect(new Set(drawn().map(String))).toEqual(new Set([String(tiles)]))
    expect(same(doc)).toBe(true)
  })

  it("a selection, a paper and a Save's mark composite nothing", async () => {
    const { doc, drawn, edit, ctx } = opened()
    await edit(() => ctx.setSelection(boxMask(W, H, [0, 0, 50, 50]), 'selectRect'))
    await edit(() => doc.setPaper('xuan'))
    await edit(() => doc.markSaved())
    await edit(() => doc.undo())
    await edit(() => doc.undo())
    expect(doc.selection).toBeNull()
    expect(drawn()).toEqual([])
  })

  it('a batch composites the box round its edits, and the whole picture when one of them may change it all', async () => {
    const { doc, drawn, edit } = opened()
    await edit(() =>
      group(doc, 'brush', () => {
        fill(doc, [0, 0, 10, 10], 100)
        fill(doc, [130, 70, 140, 80], 100)
      }),
    )
    expect(drawn().at(-1)).toEqual([0, 0, 192, 128])
    await edit(() =>
      group(doc, 'brush', () => {
        fill(doc, [0, 0, 10, 10], 50)
        doc.setLayer(0, { opacity: 0.5 })
      }),
    )
    expect(drawn().at(-1)).toEqual(ALL)
    await edit(() => doc.undo())
    expect(drawn().at(-1)).toEqual(ALL)
    expect(same(doc)).toBe(true)
  })

  it('layers moved as one composite the box round all of them', async () => {
    const { doc, drawn, edit } = opened()
    await edit(() => {
      const edits = [0, 3].map((i) => doc.begin('move', doc.layers[i]!)!)
      edits[0]!.touch(0, 0, 10, 10)
      edits[1]!.touch(300, 300, 310, 310)
      doc.layers[0]!.pixels.data.fill(90, 0, 40)
      doc.layers[3]!.pixels.data.fill(90, (305 * W + 305) * 4, (305 * W + 310) * 4)
      doc.commit(joined(edits))
    })
    expect(drawn()).toEqual([[0, 0, 320, 320]])
    expect(same(doc)).toBe(true)
  })

  it("after a dialog's preview a small change draws the whole picture", async () => {
    const { doc, edit, ctx } = opened()
    ctx.recomposite(undefined, ([x0, y0, x1, y1]) => solid(x1 - x0, y1 - y0, [255, 0, 0, 255]))
    expect(same(doc)).toBe(false)
    await edit(() => fill(doc, [0, 0, 10, 10], 100))
    expect(same(doc)).toBe(true)
  })

  it('effects and a dropped shape are drawn whole', async () => {
    const { doc, drawn, edit } = opened()
    doc.layer.style = { outerGlow: { color: '#ff0000', opacity: 50, size: 90 } }
    await edit(() => fill(doc, [0, 0, 10, 10], 100))
    expect(drawn().at(-1)).toEqual(ALL)
    delete doc.layer.style
    doc.layer.shape = { geometry: { kind: 'rect' } } as never
    await edit(() => fill(doc, [0, 0, 10, 10], 50))
    expect(doc.layer.shape).toBeUndefined()
    expect(drawn().at(-1)).toEqual(ALL)
  })

  it('a hundred seeded edits, undos and redos leave on the canvas what the document holds', async () => {
    const { doc, drawn, edit } = opened()
    let seed = 7
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return Math.floor((seed / 2147483648) * n)
    }
    const box = (): Box => {
      const [x, y] = [random(W - 90), random(H - 90)]
      return [x, y, x + 1 + random(89), y + 1 + random(89)]
    }
    let parts = 0
    for (let n = 0; n < 100; n++) {
      await edit(async () => {
        const act = random(10)
        if (act < 4) fill(doc, box(), random(256))
        else if (act < 6) doc.undo()
        else if (act < 7) doc.redo()
        else if (act < 8) doc.active = random(doc.layers.length)
        else if (act < 9) doc.setLayer(random(doc.layers.length), { opacity: random(11) / 10 })
        else await group(doc, 'brush', () => [1, 2].forEach(() => fill(doc, box(), random(256))))
      })
      parts += drawn().filter((b) => String(b) !== String(ALL)).length
      expect(same(doc), `after edit ${n}`).toBe(true)
    }
    expect(parts).toBeGreaterThan(50)
  })
})

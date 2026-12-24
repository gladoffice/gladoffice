// SPDX-License-Identifier: Apache-2.0
// Slides PowerPoint opens: 1 to 56 in a side (docs/spec/pptx-mapping.md, Decisions 1).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createShape,
  createText,
  type ShapeElement,
} from '@gladoffice/artboard/model'
import { openPptx } from '@gladoffice/pptx-engine'
import { exportLosses, exportPptx, importPptx, savePptxOnto } from '../src/index'

const IN = 914_400

/** a page with a shape a little off its middle, which must not be pulled to it */
function sized(width: number, height: number) {
  const doc = createDocument({ width, height, name: 'Size' })
  const box = createShape({
    x: width * 0.42,
    y: height * 0.42,
    width: width * 0.1,
    height: height * 0.1,
  })
  const words = createText({ x: 0, y: 0, width, height: height * 0.3, text: 'Words', fontSize: 40 })
  doc.pages[0]!.elements = [box, words]
  return doc
}
async function slide(bytes: Uint8Array) {
  const { deck } = await openPptx(bytes)
  return { size: deck.size, elements: deck.slides[0]!.elements }
}

describe('slide size', () => {
  it.each([
    ['icon', 128, 128, IN, IN],
    ['banner', 1092, 135, Math.round((1092 / 135) * IN), IN],
    ['long page', 1080, 8065, Math.round((1080 / 8065) * 56 * IN), 56 * IN],
    ['A0 at 300 dpi', 9933, 14043, Math.round((9933 / 14043) * 56 * IN), 56 * IN],
    ['1 in', 144, 144, IN, IN],
    ['56 in', 1080, 8064, 1080 * 6350, 56 * IN],
  ])(
    'a document under 1 in or over 56 in is scaled as a whole: %s',
    async (name, width, height, cx, cy) => {
      const doc = sized(width, height)
      const as = structuredClone(doc)
      const { bytes, notice } = await exportPptx(doc)
      expect(exportLosses(notice).scaled).toBe(!['1 in', '56 in'].includes(name))
      const { size, elements } = await slide(bytes)
      expect(doc).toEqual(as)
      expect(Math.abs(size.cx - cx)).toBeLessThanOrEqual(1)
      expect(size.cy).toBe(cy)
      const { x, y, cx: w, cy: h } = elements[0]!.transform.offset
      expect(x! / size.cx).toBeCloseTo(0.42, 3)
      expect(y! / size.cy).toBeCloseTo(0.42, 3)
      expect(w! / size.cx).toBeCloseTo(0.1, 3)
      expect(h! / size.cy).toBeCloseTo(0.1, 3)
    },
  )

  it('an opened deck keeps its size, and what is on it, over 56 in', async () => {
    // a deck of 40 × 30 in, every measure doubled
    const files = unzipSync((await exportPptx(sized(5760, 4320))).bytes)
    for (const name of Object.keys(files))
      if (/presentation\.xml$|slides\/slide1\.xml$/.test(name))
        files[name] = strToU8(
          strFromU8(files[name]!).replace(/<(?:p:sldSz|a:off|a:ext) [^>]*>/g, (tag) =>
            tag.replace(/="(\d+)"/g, (_, n) => `="${Number(n) * 2}"`),
          ),
        )
    const bytes = zipSync(files)
    const { doc, source } = await importPptx(bytes)
    const base = { bytes, source, snapshot: structuredClone(doc) }
    const shape = doc.pages[0]!.elements[0] as ShapeElement
    shape.fill = '#ff0000'
    const [was, now] = [await slide(bytes), await slide((await savePptxOnto(doc, base)).bytes)]
    expect(now.size).toEqual(was.size)
    expect(now.size).toMatchObject({ cx: 80 * IN, cy: 60 * IN })
    const places = (of: typeof was) => of.elements.map((e) => e.transform.offset)
    expect(places(now)).toEqual(places(was))
  })

  it('a page no slide can hold is refused', async () => {
    await expect(exportPptx(sized(100, 6000))).rejects.toThrow('PowerPoint has no slide')
  })
})

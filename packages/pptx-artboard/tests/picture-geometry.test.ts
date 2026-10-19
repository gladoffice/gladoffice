// SPDX-License-Identifier: Apache-2.0
// Pictures cut to a shape through PowerPoint (docs/spec/editors.md, Pictures cut to a shape).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { createDocument, createImage, MASKS, type ImageElement } from '@gladoffice/artboard/model'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'

const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII='

const picture = (more: Partial<ImageElement> = {}, i = 0) =>
  Object.assign(
    createImage({
      src: png,
      x: 20 + (i % 8) * 220,
      y: 20 + Math.floor(i / 8) * 220,
      width: 200,
      height: 160,
      naturalAspect: 1,
    }),
    more,
  )

async function exported(elements: ImageElement[]) {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = elements
  const out = await exportPptx(doc)
  expect(out.notice).toEqual([])
  if (xmllintAvailable()) expect(await validatePptx(out.bytes)).toEqual([])
  const xml = await (
    await JSZip.loadAsync(out.bytes)
  )
    .file('ppt/slides/slide1.xml')!
    .async('string')
  return { bytes: out.bytes, pics: xml.match(/<p:pic>[\s\S]*?<\/p:pic>/g) ?? [] }
}

const pictures = async (bytes: Uint8Array) =>
  (await importPptx(bytes)).doc.pages[0]!.elements.filter(
    (el): el is ImageElement => el.type === 'image',
  )

/** what decides the outline: the mask, else the radius */
const outline = (el: ImageElement) => (el.mask ? { mask: el.mask } : { radius: el.radius })

describe('pictures cut to a shape in PowerPoint', () => {
  it('pictures write their circle, radius and mask as PowerPoint geometry', async () => {
    const { pics } = await exported([
      picture(),
      picture({ radius: 'circle' }, 1),
      picture({ radius: 40 }, 2),
      picture({ mask: 'pill' }, 3),
      picture({ mask: 'diamond', flipH: true }, 4),
      picture({ mask: 'prst:star5' }, 5),
      picture({ mask: 'blob-1' }, 6),
      picture({ mask: 'leaf', flipH: true }, 7),
      picture({ mask: 'heart', borderColor: '#ff0000', borderWidth: 4, radius: 'circle' }, 8),
    ])
    expect(pics).toHaveLength(9)
    expect(pics[0]).toContain('<a:prstGeom prst="rect">')
    expect(pics[1]).toContain('<a:prstGeom prst="ellipse"><a:avLst></a:avLst></a:prstGeom>')
    // 40 px of the 160 px side
    expect(pics[2]).toContain(
      '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 25000"/>',
    )
    expect(pics[3]).toContain(
      '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 50000"/>',
    )
    // a symmetric preset stays a preset on a flipped picture
    expect(pics[4]).toContain('<a:prstGeom prst="diamond">')
    expect(pics[5]).toContain('<a:prstGeom prst="star5">')
    for (const pic of pics.slice(6)) {
      expect(pic).toContain('<a:custGeom>')
      expect(pic).not.toContain('<a:prstGeom')
    }
    // the leaf's outline is written mirrored, so PowerPoint's flip draws it as the editor
    expect(pics[7]).toMatch(/<a:xfrm[^>]*flipH="1"/)
    const leaf = /<a:path w="(\d+)"[^>]*><a:moveTo><a:pt x="(\d+)" y="(\d+)"/.exec(pics[7]!)!
    expect(Number(leaf[2])).toBe(0)
    // the border goes along the outline; the mask wins over the circle
    expect(pics[8]).toMatch(/<a:ln w="25400"><a:solidFill><a:srgbClr val="FF0000"\/>/)
    expect(pics[8]).not.toContain('prst="ellipse"')
  })

  it('picture geometry imports as radius, circle or mask', async () => {
    const geometries = [
      '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>',
      '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 25000"/></a:avLst></a:prstGeom>',
      '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 50000"/></a:avLst></a:prstGeom>',
      '<a:prstGeom prst="heart"><a:avLst/></a:prstGeom>',
      '<a:prstGeom prst="diamond"><a:avLst/></a:prstGeom>',
      '<a:prstGeom prst="star5"><a:avLst><a:gd name="adj" fmla="val 30000"/></a:avLst></a:prstGeom>',
      // a freeform that is no shape of the menu: a rectangle, as before
      '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="100" h="100"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="100" y="10"/></a:lnTo><a:lnTo><a:pt x="30" y="100"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom>',
    ]
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages[0]!.elements = geometries.map((_, i) => picture({}, i))
    const zip = await JSZip.loadAsync((await exportPptx(doc)).bytes)
    const name = 'ppt/slides/slide1.xml'
    let i = 0
    zip.file(
      name,
      (await zip.file(name)!.async('string')).replace(
        /<a:prstGeom prst="rect"><a:avLst\/><\/a:prstGeom>/g,
        () => geometries[i++]!,
      ),
    )
    expect(i).toBe(geometries.length)
    const back = await pictures(await zip.generateAsync({ type: 'uint8array' }))
    expect(back.map(outline)).toEqual([
      { radius: 'circle' },
      { radius: 40 },
      { mask: 'pill' },
      { mask: 'prst:heart' },
      { mask: 'diamond' },
      { mask: 'prst:star5' },
      { radius: 0 },
    ])
  })

  it('a picture from the file takes a mask when the deck is saved onto it', async () => {
    const { bytes: original } = await exported([picture(), picture({ radius: 'circle' }, 1)])
    const { doc, source } = await importPptx(original)
    const base = { bytes: original, source, snapshot: structuredClone(doc) }
    const [first, second] = doc.pages[0]!.elements as ImageElement[]
    Object.assign(first!, { mask: 'heart', borderColor: '#336699', borderWidth: 3 })
    // an arch keeps its round top through a resize: written again, not stretched
    Object.assign(second!, { mask: 'arch', radius: 0 })
    const once = await savePptxOnto(doc, base)
    const again = await importPptx(once.bytes)
    const resized = again.doc.pages[0]!.elements as ImageElement[]
    expect(resized.map(outline)).toEqual([{ mask: 'heart' }, { mask: 'arch' }])
    expect(resized[0]).toMatchObject({ borderColor: '#336699', borderWidth: 3 })
    // only resized: an aspect-aware mask is written again, not stretched by PowerPoint
    const snapshot = structuredClone(again.doc)
    resized[1]!.height = 400
    const twice = await savePptxOnto(again.doc, {
      bytes: once.bytes,
      source: again.source,
      snapshot,
    })
    const back = await pictures(twice.bytes)
    expect(back.map(outline)).toEqual([{ mask: 'heart' }, { mask: 'arch' }])
    expect(back[1]!.height).toBe(400)
  })

  it('masks, circles and radii round-trip through PowerPoint', async () => {
    const shaped = [
      picture({ radius: 'circle' }),
      picture({ radius: 24 }),
      ...MASKS.filter((id) => id !== 'circle' && id !== 'rounded-rect').map((mask) =>
        picture({ mask }),
      ),
      // the mask with a crop, a rotation and flips: the shape stays, the picture moves
      picture({ mask: 'leaf', flipH: true, rotation: 30, cropScale: 1.5, cropX: 0.2 }),
      picture({ mask: 'speech-bubble', flipV: true }),
      picture({ mask: 'arch', flipH: true, flipV: true }),
    ].map((el, i) => Object.assign(el, { x: 20 + (i % 8) * 220, y: 20 + Math.floor(i / 8) * 220 }))
    const { bytes } = await exported(shaped)
    const back = await pictures(bytes)
    expect(back.map(outline)).toEqual(shaped.map(outline))
    const leaf = back.at(-3)!
    expect(leaf).toMatchObject({ flipH: true, flipV: false, rotation: 30 })
    expect(leaf.cropScale).toBeCloseTo(1.5, 2)
  })
})

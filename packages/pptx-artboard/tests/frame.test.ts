// SPDX-License-Identifier: Apache-2.0
// Empty picture frames through PowerPoint (docs/spec/pptx-mapping.md, Empty picture frames).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createImage,
  type CanvasElement,
  type GroupElement,
  type ImageElement,
} from '@gladoffice/artboard/model'
import { groupElements, openPptx, savePptx } from '@gladoffice/pptx-engine'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'

const EMU = 6350
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII='

/** a template's photo slot: no picture yet */
const slot = (more: Partial<ImageElement> = {}, i = 0) =>
  Object.assign(
    createImage({
      role: 'picture',
      x: 40 + (i % 6) * 300,
      y: 40 + Math.floor(i / 6) * 300,
      width: 240,
      height: 180,
    }),
    more,
  )

async function exported(elements: CanvasElement[]) {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = elements
  const out = await exportPptx(doc)
  const xml = strFromU8(unzipSync(out.bytes)['ppt/slides/slide1.xml']!)
  return {
    ...out,
    xml,
    shapes: xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g) ?? [],
  }
}

const frames = async (bytes: Uint8Array) =>
  (await importPptx(bytes)).doc.pages[0]!.elements.filter(
    (el): el is ImageElement => el.type === 'image',
  )

/** what a frame is apart from its id (an opened deck marks non-neutral filters as the
 * user's own, as for any picture) */
const kept = (el: ImageElement) => {
  const { id: _id, custom: _custom, ...rest } = el
  return rest
}

describe('empty picture frames in PowerPoint', () => {
  it("an empty rectangular frame is written as a grey shape with the frame's box and the marker", async () => {
    const { shapes, notice } = await exported([slot({ x: 100, y: 50, rotation: 15, flipH: true })])
    expect(notice).toEqual([])
    expect(shapes).toHaveLength(1)
    const sp = shapes[0]!
    expect(sp).toMatch(
      /<p:cNvPr id="\d+" name="Picture Frame \d+" descr="gladoffice:frame \{&quot;role&quot;:&quot;picture&quot;\}"/,
    )
    expect(sp).toContain(
      `<a:off x="${100 * EMU}" y="${50 * EMU}"/><a:ext cx="${240 * EMU}" cy="${180 * EMU}"/>`,
    )
    expect(sp).toMatch(/<a:xfrm[^>]*rot="900000"/)
    expect(sp).toMatch(/<a:xfrm[^>]*flipH="1"/)
    expect(sp).toContain('<a:prstGeom prst="rect">')
    expect(sp).toContain('<a:solidFill><a:srgbClr val="E8EAF0"/></a:solidFill>')
    expect(sp).toMatch(/<a:ln w="9525"><a:solidFill><a:srgbClr val="AAB2C5"\/>/)
    expect(sp).not.toContain('<p:ph')
  })

  it('a rounded frame keeps its corner radius', async () => {
    const { shapes } = await exported([slot({ radius: 45 })])
    // 45 px of the 180 px side
    expect(shapes[0]).toContain(
      '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 25000"/>',
    )
    expect(shapes[0]).toContain('&quot;radius&quot;:45')
  })

  it('a circle-masked frame is an ellipse', async () => {
    const { shapes } = await exported([
      slot({ radius: 'circle', borderColor: '#6B4423', borderWidth: 3 }),
    ])
    expect(shapes[0]).toContain('<a:prstGeom prst="ellipse">')
    // its own border replaces the thin grey one
    expect(shapes[0]).toMatch(/<a:ln w="19050"><a:solidFill><a:srgbClr val="6B4423"\/>/)
    expect(shapes[0]).not.toContain('AAB2C5')
  })

  it("a masked frame uses the picture's mask geometry", async () => {
    const { shapes } = await exported([
      slot({ mask: 'pill' }, 0),
      slot({ mask: 'prst:star5' }, 1),
      slot({ mask: 'blob-1' }, 2),
    ])
    expect(shapes).toHaveLength(3)
    expect(shapes[0]).toContain(
      '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 50000"/>',
    )
    expect(shapes[1]).toContain('<a:prstGeom prst="star5">')
    expect(shapes[2]).toContain('<a:custGeom>')
    expect(shapes[2]).not.toContain('<a:prstGeom')
  })

  it('frames in a group are written in their places', async () => {
    const a = slot({ x: 0, y: 0, width: 100, height: 100, radius: 'circle' })
    const b = slot({ x: 150, y: 0, width: 100, height: 100 })
    const group: GroupElement = {
      id: 'g',
      type: 'group',
      x: 300,
      y: 200,
      width: 250,
      height: 100,
      rotation: 0,
      opacity: 1,
      children: [a, b],
    }
    const { shapes, notice } = await exported([group])
    expect(notice).toEqual([])
    expect(shapes).toHaveLength(2)
    expect(shapes[0]).toContain(`<a:off x="${300 * EMU}" y="${200 * EMU}"/>`)
    expect(shapes[0]).toContain('prst="ellipse"')
    expect(shapes[1]).toContain(`<a:off x="${450 * EMU}" y="${200 * EMU}"/>`)
  })

  it('a picture that cannot be loaded leaves its frame', async () => {
    const lost = slot({ src: 'https://elsewhere.example/photo.jpg', name: 'Hero' })
    const { shapes, notice } = await exported([lost])
    expect(notice).toEqual([{ page: 0, kind: 'image-source', element: 'Hero' }])
    expect(shapes).toHaveLength(1)
    expect(shapes[0]).toContain('descr="gladoffice:frame')
    expect(shapes[0]).not.toContain('elsewhere.example')
  })

  it('empty frames validate against the schema', async () => {
    const { bytes } = await exported([
      slot(),
      slot({ radius: 30, opacity: 0.6 }, 1),
      slot({ radius: 'circle', shadow: { x: 4, y: 4, blur: 8, color: '#00000055' } }, 2),
      slot({ mask: 'heart', flipV: true }, 3),
      slot({ mask: 'leaf', flipH: true, borderColor: '#336699', borderWidth: 2 }, 4),
      slot({ role: 'qr', radius: 0 }, 5),
    ])
    if (!xmllintAvailable()) return
    expect(await validatePptx(bytes)).toEqual([])
  })

  it('export then import gives back the empty frames with the same box and shape', async () => {
    const made = [
      slot({ x: 100, y: 50, rotation: 15 }, 0),
      slot({ radius: 45 }, 1),
      slot({ radius: 'circle', borderColor: '#6b4423', borderWidth: 3 }, 2),
      slot({ mask: 'blob-1', flipH: true }, 3),
      slot({ mask: 'prst:star5', opacity: 0.5 }, 4),
      slot(
        {
          role: 'qr',
          name: 'Ticket code',
          filters: {
            brightness: 100,
            contrast: 104,
            saturate: 108,
            blur: 0,
            grayscale: 0,
            sepia: 14,
            hueRotate: 0,
          },
          naturalAspect: 1.5,
          shadow: { x: 4, y: 4, blur: 8, color: '#000000' },
        },
        5,
      ),
      // a frame that is no role's: a decoration waiting for a picture
      slot({ role: undefined }, 6),
    ]
    const back = await frames((await exported(made)).bytes)
    expect(back.map(kept)).toEqual(made.map(kept))
  })

  it('a marker frame inside a PowerPoint group comes back as a frame', async () => {
    const { bytes } = await exported([slot({}, 0), slot({ radius: 'circle' }, 1)])
    const opened = await openPptx(bytes)
    const slide = opened.deck.slides[0]!
    groupElements(
      opened,
      0,
      slide.elements.map((e) => e.id),
    )
    const grouped = await savePptx(opened)
    const [group] = (await importPptx(grouped)).doc.pages[0]!.elements
    expect(group?.type).toBe('group')
    const children = group!.type === 'group' ? group!.children : []
    expect(children.map((c) => c.type)).toEqual(['image', 'image'])
    expect(children.map((c) => (c as ImageElement).radius)).toEqual([0, 'circle'])
    expect(children.every((c) => c.type === 'image' && !c.src && c.role === 'picture')).toBe(true)
  })

  it("a frame's payload cannot set its source", async () => {
    const { bytes } = await exported([slot()])
    const zip = unzipSync(bytes)
    const path = 'ppt/slides/slide1.xml'
    const payload = JSON.stringify({
      role: 'picture',
      src: 'https://tracker.example/pixel.png',
      type: 'text',
      id: 'evil',
      x: 9999,
      link: { url: 'https://tracker.example/' },
      borderColor: 'red;background:url(https://tracker.example/)',
      cropScale: 'big',
      filters: { sepia: 'url(x)', contrast: 120 },
    }).replace(/"/g, '&quot;')
    zip[path] = strToU8(
      strFromU8(zip[path]!).replace(
        /descr="gladoffice:frame[^"]*"/,
        `descr="gladoffice:frame ${payload}"`,
      ),
    )
    const [frame] = await frames(zipSync(zip))
    expect(frame).toMatchObject({ type: 'image', src: '', role: 'picture', x: 40, cropScale: 1 })
    expect(frame!.id).not.toBe('evil')
    expect(frame!.link).toBeUndefined()
    expect(frame!.borderColor).toBeUndefined()
    expect(frame!.filters).toMatchObject({ sepia: 0, contrast: 120 })
  })

  it('a changed frame saved onto its pptx is written again', async () => {
    const { bytes } = await exported([slot()])
    const { doc, source } = await importPptx(bytes)
    const base = { bytes, source, snapshot: structuredClone(doc) }
    const frame = doc.pages[0]!.elements[0] as ImageElement
    frame.radius = 'circle'
    frame.borderColor = '#336699'
    frame.borderWidth = 2
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const [again] = await frames(saved.bytes)
    expect(again).toMatchObject({
      src: '',
      radius: 'circle',
      borderColor: '#336699',
      borderWidth: 2,
    })
    // and a frame that gets its picture becomes a picture
    const filled = await importPptx(saved.bytes)
    const base2 = {
      bytes: saved.bytes,
      source: filled.source,
      snapshot: structuredClone(filled.doc),
    }
    ;(filled.doc.pages[0]!.elements[0] as ImageElement).src = png
    const twice = await savePptxOnto(filled.doc, base2)
    const xml = strFromU8(unzipSync(twice.bytes)['ppt/slides/slide1.xml']!)
    expect(xml).toContain('<p:pic>')
    expect(xml).not.toContain('gladoffice:frame')
  })
})

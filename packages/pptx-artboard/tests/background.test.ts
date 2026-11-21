// SPDX-License-Identifier: Apache-2.0
// Format Background (docs/spec/editors.md, Format Background).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createPage,
  createShape,
  type ShapeElement,
} from '@gladoffice/artboard/model'
import { openPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'
import { coverCrop } from '../src/export-paint'

const repo = resolve(import.meta.dirname, '../../..')
// a 192 × 192 PNG
const png = `data:image/png;base64,${readFileSync(resolve(repo, 'apps/web/public/icon-192.png')).toString('base64')}`

describe('picture backgrounds', () => {
  it('a picture background round-trips through PowerPoint, stretched and tiled', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Backgrounds' })
    doc.pages.push(createPage())
    doc.pages[0]!.backgroundImage = { src: png, mode: 'stretch', transparency: 0.25 }
    doc.pages[1]!.backgroundImage = { src: png, mode: 'tile', tile: { width: 96, height: 96 } }
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const xml = (await openPptx(bytes)).deck.slides.map((s) => s.bodyPrefix)
    expect(xml[0]).toMatch(
      /<p:bg><p:bgPr><a:blipFill[^>]*><a:blip [^>]*><a:alphaModFix amt="75000"\/>/,
    )
    expect(xml[0]).toContain('<a:stretch>')
    expect(xml[1]).toContain('<a:tile tx="0" ty="0" sx="50000" sy="50000"')

    const { doc: back, report } = await importPptx(bytes)
    expect(report.items.filter((i) => i.code.startsWith('background'))).toEqual([])
    expect(back.pages[0]!.backgroundImage).toMatchObject({ mode: 'stretch', transparency: 0.25 })
    expect(back.pages[1]!.backgroundImage).toMatchObject({
      mode: 'tile',
      tile: { width: 96, height: 96 },
    })
    // no picture element stands in for the background any more
    expect(back.pages.every((p) => p.elements.length === 0)).toBe(true)
  })
})

describe('filled picture backgrounds', () => {
  it('coverCrop keeps the centre of the picture at the box’s aspect', () => {
    // a square picture on a 16:9 box: the middle 56.25 % of its height
    expect(coverCrop({ w: 192, h: 192 }, 1920, 1080)).toEqual({ t: 21875, b: 21875 })
    // a 2:1 picture on a square box: the middle half of its width
    expect(coverCrop({ w: 400, h: 200 }, 100, 100)).toEqual({ l: 25000, r: 25000 })
    // the same aspect: no crop
    expect(coverCrop({ w: 160, h: 90 }, 1920, 1080)).toEqual({})
  })

  it('a filled background exports as a centred srcRect crop', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Fill' })
    doc.pages[0]!.backgroundImage = { src: png, mode: 'fill', transparency: 0.25 }
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const bg = /<p:bg>[\s\S]*?<\/p:bg>/.exec((await openPptx(bytes)).deck.slides[0]!.bodyPrefix)![0]
    expect(bg).toMatch(
      /<a:blip [^>]*><a:alphaModFix amt="75000"\/><\/a:blip><a:srcRect t="21875" b="21875"\/><a:stretch>/,
    )
    const { doc: back } = await importPptx(bytes)
    expect(back.pages[0]!.backgroundImage).toMatchObject({ mode: 'fill', transparency: 0.25 })
  })

  it('a filled shape picture exports as a centred srcRect crop of its box', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Shape fill' })
    doc.pages[0]!.elements = [
      createShape({
        id: 'card',
        x: 100,
        y: 100,
        width: 400,
        height: 200,
        fillImage: { src: png, mode: 'fill' },
      }),
      createShape({
        id: 'flat',
        x: 600,
        y: 100,
        width: 400,
        height: 200,
        fillImage: { src: png, mode: 'stretch' },
      }),
    ]
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const xml = (await openPptx(bytes)).deck.slides[0]!.elements.map((e) => e.anchor.originalXml)
    // a square picture on a 2:1 box: the middle half of its height
    expect(xml[0]).toMatch(
      /<\/a:blip><a:srcRect t="25000" b="25000"\/><a:stretch>|<a:blip [^>]*\/><a:srcRect t="25000" b="25000"\/><a:stretch>/,
    )
    expect(xml[1]).not.toContain('<a:srcRect')
    const { doc: back } = await importPptx(bytes)
    const modes = back.pages[0]!.elements.map((e) => (e as ShapeElement).fillImage?.mode)
    expect(modes).toEqual(['fill', 'stretch'])
  })
})

/** a deck whose slide master draws a rectangle on every slide */
async function deckWithMasterShape(): Promise<Uint8Array> {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Master' })
  doc.pages.push(createPage())
  const zip = unzipSync((await exportPptx(doc)).bytes)
  const name = 'ppt/slideMasters/slideMaster1.xml'
  const shape =
    '<p:sp><p:nvSpPr><p:cNvPr id="90" name="Band"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
    '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="457200"/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="1F4E79"/></a:solidFill></p:spPr></p:sp>'
  zip[name] = strToU8(strFromU8(zip[name]!).replace('</p:spTree>', `${shape}</p:spTree>`))
  return zipSync(zip)
}

describe('background graphics', () => {
  it('hide background graphics hides the master shapes and saves showMasterSp', async () => {
    const original = await deckWithMasterShape()
    const { doc, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const masters = doc.pages.map((p) => p.elements.filter((e) => e.master))
    expect(masters.map((m) => m.length)).toEqual([1, 1])
    for (const el of masters[0]!) el.hidden = true

    const { bytes } = await savePptxOnto(doc, base)
    const slides = (await openPptx(bytes)).deck.slides
    expect(slides[0]!.bodyPrefix).toMatch(/<p:sld\b[^>]*showMasterSp="0"/)
    expect(slides[1]!.bodyPrefix).not.toContain('showMasterSp')
    const back = (await importPptx(bytes)).doc
    expect(back.pages[0]!.elements.filter((e) => e.master)).toHaveLength(0)
    expect(back.pages[1]!.elements.filter((e) => e.master)).toHaveLength(1)
  })

  it('a deleted master graphic stays deleted on a slide that says showMasterSp="1"', async () => {
    const zip = unzipSync(await deckWithMasterShape())
    for (const [name, attr] of [
      ['ppt/slides/slide1.xml', 'showMasterSp="1"'],
      ['ppt/slides/slide2.xml', "showMasterSp='true'"],
    ] as const)
      zip[name] = strToU8(strFromU8(zip[name]!).replace(/<p:sld\b/, `<p:sld ${attr}`))
    const original = zipSync(zip)
    const { doc, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    // the user unlocks the master graphic and deletes it, on both slides
    for (const page of doc.pages) page.elements = page.elements.filter((e) => !e.master)

    const { bytes } = await savePptxOnto(doc, base)
    for (const slide of (await openPptx(bytes)).deck.slides) {
      const open = /<p:sld\b[^>]*>/.exec(slide.bodyPrefix)![0]
      expect(open.match(/showMasterSp=/g)).toHaveLength(1)
      expect(open).toContain('showMasterSp="0"')
    }
    const back = (await importPptx(bytes)).doc
    expect(back.pages.map((p) => p.elements.filter((e) => e.master).length)).toEqual([0, 0])
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
  })
})

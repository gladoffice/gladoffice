// SPDX-License-Identifier: Apache-2.0
// A new <p:timing> goes after the slide's transition and before its own extLst, never
// into p:cSld, whose extLst PowerPoint fills with p14:creationId
// (docs/spec/pptx-media-timing.md, docs/spec/pptx-mapping.md "Saving onto the original").
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDocument, createMedia, createShape } from '@gladoffice/artboard/model'
import { openPptx, patchSlideTimingXml, patchSlideXml } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'
import { patchMediaTimingXml } from '../src/media-timing'

const SLIDE = 'ppt/slides/slide1.xml'
const P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main'
const CREATION_ID =
  '<p:extLst><p:ext uri="{BB962C8B-B14F-4D97-AF65-F5344CB8AC3E}">' +
  `<p14:creationId xmlns:p14="${P14}" val="585844817"/></p:ext></p:extLst>`
const TRANSITION =
  '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ' +
  `xmlns:p14="${P14}"><mc:Choice Requires="p14"><p:transition spd="slow" p14:dur="2000"><p:fade/></p:transition></mc:Choice>` +
  '<mc:Fallback><p:transition spd="slow"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>'
const SLIDE_EXT =
  '<p:extLst><p:ext uri="{E2F1A3C4-5B6D-4E7F-8091-A2B3C4D5E6F7}">' +
  `<p14:creationId xmlns:p14="${P14}" val="1"/></p:ext></p:extLst>`

/** A slide shaped as PowerPoint saves it: creationId in p:cSld, an AC-wrapped transition
 * and a slide-level extLst, no timing yet. */
async function powerPointDeck(slideExt: boolean): Promise<Uint8Array> {
  const doc = createDocument({ width: 960, height: 540 })
  doc.pages[0]!.elements.push(
    createShape({ shapeId: 'rect', x: 10, y: 10, width: 100, height: 80 }),
  )
  const zip = unzipSync((await exportPptx(doc)).bytes)
  let xml = strFromU8(zip[SLIDE]!)
  expect(xml).not.toContain('<p:timing')
  expect(xml).not.toContain('<p:transition')
  xml = xml.replace('</p:spTree>', `</p:spTree>${CREATION_ID}`)
  xml = /<\/p:clrMapOvr>|<p:clrMapOvr\/>/.test(xml)
    ? xml.replace(/<\/p:clrMapOvr>|<p:clrMapOvr\/>/, (m) => `${m}${TRANSITION}`)
    : xml.replace('</p:cSld>', `</p:cSld>${TRANSITION}`)
  if (slideExt) xml = xml.replace('</p:sld>', `${SLIDE_EXT}</p:sld>`)
  zip[SLIDE] = strToU8(xml)
  return zipSync(zip)
}

/** Slide-level structure after the shapes, in document order. */
const order = (xml: string) =>
  [
    ...xml
      .slice(xml.lastIndexOf('</p:spTree>'))
      .matchAll(/<(\/?)(p:cSld|p:timing|p:extLst|mc:AlternateContent)\b/g),
  ]
    .map((m) => m[1] + m[2])
    .join(' ')
const expected = (slideExt: boolean) =>
  'p:extLst /p:extLst /p:cSld mc:AlternateContent /mc:AlternateContent p:timing /p:timing' +
  (slideExt ? ' p:extLst /p:extLst' : '')

describe.each([
  ['with', true],
  ['without', false],
])('slide timing placement, %s a slide-level extLst', (_label, slideExt) => {
  it('a new timing lands after the transition and before the slide extLst, not in p:cSld', async () => {
    const opened = await openPptx(await powerPointDeck(slideExt))
    const slide = opened.deck.slides[0]!
    const spid = 2
    // the slide as it is saved, which has its parts in order
    const written = (bodySuffix: string) => order(patchSlideXml({ ...slide, bodySuffix }))
    const anim = patchSlideTimingXml(slide.bodySuffix, [
      { spid, effect: 'fade', trigger: 'onClick', durationMs: 500, delayMs: 0 },
    ])
    expect(written(anim)).toBe(expected(slideExt))
    const loop = patchMediaTimingXml(slide.bodySuffix, [{ spid, kind: 'video', loop: true }])
    expect(written(loop)).toBe(expected(slideExt))
  })

  it('a looping video and a fade animation added to a PowerPoint slide save schema-valid', async () => {
    const bytes = await powerPointDeck(slideExt)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    const page = doc.pages[0]!
    page.elements[0]!.animation = {
      effect: 'fade',
      trigger: 'click',
      duration: 500,
      delay: 0,
      order: 1,
    }
    const video = createMedia({
      kind: 'video',
      mimeType: 'video/mp4',
      src: 'data:video/mp4;base64,AAECAw==',
      name: 'video',
    })
    video.loop = true
    page.elements.push(video)
    const saved = await savePptxOnto(doc, { bytes, source, snapshot })
    const xml = strFromU8(unzipSync(saved.bytes)[SLIDE]!)
    expect(order(xml)).toBe(expected(slideExt))
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
    const back = (await importPptx(saved.bytes)).doc.pages[0]!
    expect(back.elements[0]!.animation).toMatchObject({ effect: 'fade' })
    expect(back.elements.find((e) => e.type === 'media')).toMatchObject({ loop: true })
  })
})

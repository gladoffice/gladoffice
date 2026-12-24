// SPDX-License-Identifier: Apache-2.0
// PowerPoint's own equation boxes saved onto the original (docs/spec/pptx-mapping.md): the
// block as PowerPoint writes it (LibreOffice's import-mce.pptx), the equation in the Choice
// and a picture of it in the Fallback.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement } from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportLosses, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const read = (path: string) => new Uint8Array(readFileSync(resolve(repo, path)))
const SLIDE = 'ppt/slides/slide1.xml'
const RELS = 'ppt/slides/_rels/slide1.xml.rels'
const TYPES = '[Content_Types].xml'

const FRAME = '<a:xfrm><a:off x="914400" y="3657600"/><a:ext cx="1270000" cy="635000"/></a:xfrm>'
const MATH =
  '<a14:m><m:oMathPara xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">' +
  '<m:oMath><m:f><m:num><m:r><m:t>b</m:t></m:r></m:num><m:den><m:r><m:t>c</m:t></m:r></m:den></m:f>' +
  '</m:oMath></m:oMathPara></a14:m>'
const EQUATION =
  '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
  '<mc:Choice xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" Requires="a14">' +
  '<p:sp><p:nvSpPr><p:cNvPr id="40" name="Maths"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
  `<p:spPr>${FRAME}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
  `<p:txBody><a:bodyPr wrap="none"/><a:lstStyle/><a:p>${MATH}</a:p></p:txBody></p:sp></mc:Choice>` +
  '<mc:Fallback><p:sp><p:nvSpPr><p:cNvPr id="40" name="Maths"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
  `<p:spPr>${FRAME}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
  '<a:blipFill rotWithShape="1"><a:blip r:embed="rId9"/><a:stretch><a:fillRect/></a:stretch></a:blipFill></p:spPr>' +
  '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"><a:noFill/></a:rPr><a:t> </a:t></a:r></a:p>' +
  '</p:txBody></p:sp></mc:Fallback></mc:AlternateContent>'

const patched = (zip: Record<string, Uint8Array>, path: string, from: string, to: string) => {
  zip[path] = strToU8(strFromU8(zip[path]!).replace(from, to))
}

/** the chart deck with an equation box on its slide, opened, `edit` done to the box, saved */
async function edited(
  edit: (el: CanvasElement, page: CanvasElement[], doc: ArtboardDocument) => void,
  before = '',
) {
  const zip = unzipSync(read('fixtures/generated/chart-deck.pptx'))
  patched(zip, SLIDE, '</p:spTree>', `${before}${EQUATION}</p:spTree>`)
  patched(
    zip,
    RELS,
    '</Relationships>',
    '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/maths.png"/></Relationships>',
  )
  patched(
    zip,
    TYPES,
    '<Default Extension="xml"',
    '<Default Extension="png" ContentType="image/png"/><Default Extension="xml"',
  )
  zip['ppt/media/maths.png'] = read('apps/web/public/icon-192.png')
  const bytes = zipSync(zip)
  const { doc, source } = await importPptx(bytes)
  const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  const elements = doc.pages[0]!.elements
  edit(
    elements.find((e) => e.name === 'Maths')!,
    elements,
    doc,
  )
  const saved = await savePptxOnto(doc, base)
  return { doc, saved, slide: strFromU8(unzipSync(saved.bytes)[SLIDE]!) }
}
const frames = (slide: string) =>
  /<mc:AlternateContent[\s\S]*?<\/mc:AlternateContent>/.exec(slide)?.[0].match(/<a:xfrm.*?xfrm>/g)

describe('a PowerPoint equation box', () => {
  it('a moved, resized or turned equation box stays an equation, its frame changed in both branches', async () => {
    const { doc, saved, slide } = await edited((el) => {
      el.x += 40
      el.width += 20
      el.rotation = 15
    })
    expect(saved.notice).toEqual([])
    expect(slide).toContain(MATH)
    const frame =
      `<a:xfrm rot="900000"><a:off x="${914400 + 40 * 6350}" y="3657600"/>` +
      `<a:ext cx="${1270000 + 20 * 6350}" cy="635000"/></a:xfrm>`
    expect(frames(slide)).toEqual([frame, frame])
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])

    // and again, onto what was saved
    const next = structuredClone(doc)
    next.pages[0]!.elements.find((e) => e.name === 'Maths')!.y -= 100
    const again = await savePptxOnto(next, {
      bytes: saved.bytes,
      source: saved.source,
      snapshot: doc,
    })
    const later = strFromU8(unzipSync(again.bytes)[SLIDE]!)
    expect(again.notice).toEqual([])
    expect(later).toContain(MATH)
    expect(frames(later)).toEqual(
      [frame, frame].map((f) => f.replace('y="3657600"', `y="${3657600 - 100 * 6350}"`)),
    )
  })

  it('an equation box sent to the back keeps its block byte for byte', async () => {
    const { saved, slide } = await edited((el, page) => {
      page.splice(page.indexOf(el), 1)
      page.unshift(el)
    })
    expect(saved.notice).toEqual([])
    expect(slide).toContain(EQUATION)
  })

  it('a renamed, linked and unlinked equation box stays an equation, in both branches', async () => {
    const { doc, saved, slide } = await edited((el) => {
      el.name = 'Speed & "time" $1'
      el.link = { url: 'https://example.com/maths' }
      el.x += 40
    })
    // the engine gives the first shape of an edited slide's block a creationId as it saves
    const boxes = (xml: string) =>
      xml
        .match(/<p:cNvPr id="40".*?<\/?p:cNvSpPr/g)!
        .map((s) => s.replace(/<a:extLst>.*?<\/a:extLst>/, ''))
    expect(saved.notice).toEqual([])
    expect(slide).toContain(MATH)
    const [choice, fallback] = boxes(slide)
    expect(choice).toContain('name="Speed &amp; &quot;time&quot; $1"')
    expect(choice).toMatch(/<a:hlinkClick\b[^>]*r:id="rId\d+"/)
    expect(fallback).toBe(choice)
    expect(frames(slide)).toEqual(Array(2).fill(FRAME.replace('914400', `${914400 + 40 * 6350}`)))
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
    const read = (await importPptx(saved.bytes)).doc.pages[0]!.elements
    expect(read.find((e) => e.name === 'Speed & "time" $1')?.link).toEqual({
      url: 'https://example.com/maths',
    })

    const next = structuredClone(doc)
    delete next.pages[0]!.elements.find((e) => e.link)!.link
    const again = await savePptxOnto(next, {
      bytes: saved.bytes,
      source: saved.source,
      snapshot: doc,
    })
    const zip = unzipSync(again.bytes)
    const later = strFromU8(zip[SLIDE]!)
    expect(again.notice).toEqual([])
    expect(later).toContain(MATH)
    expect(boxes(later).join()).not.toContain('hlinkClick')
    expect(strFromU8(zip[RELS]!)).not.toContain('example.com/maths')
  })

  it('an equation box changed in more is written as its picture, and the save says so', async () => {
    const { saved, slide } = await edited((el) => (el.opacity = 0.5))
    expect(slide).not.toContain('m:oMath')
    expect(saved.notice).toEqual([{ page: 0, kind: 'equation', element: 'Maths' }])
    expect(exportLosses(saved.notice).lost).toEqual([{ slide: 1, kind: 'equation' }])
  })

  it('a copied equation box is a picture in PowerPoint, and the save says so', async () => {
    const copy = (el: CanvasElement) => ({ ...structuredClone(el), id: 'copy', x: el.x + 30 })
    const onSlide = await edited((el, page) => page.push(copy(el)))
    expect(onSlide.slide.match(/<m:oMath\b/g)).toHaveLength(1)
    expect(onSlide.saved.notice).toEqual([{ page: 0, kind: 'equation', element: 'Maths' }])
    // on a new slide, the box itself deleted
    const onNew = await edited((el, page, doc) => {
      doc.pages.push({ ...structuredClone(doc.pages[0]!), id: 'new', elements: [copy(el)] })
      page.splice(page.indexOf(el), 1)
    })
    expect(onNew.saved.notice).toEqual([{ page: 1, kind: 'equation', element: 'Maths' }])
  })

  it('an equation box with the id of another shape is still the one moved, hidden or copied', async () => {
    const other =
      '<p:sp><p:nvSpPr><p:cNvPr id="40" name="Other"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="635000" cy="635000"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>'
    const moved = await edited((el) => (el.x += 40), other)
    expect(moved.saved.notice).toEqual([])
    expect(moved.slide).toContain(MATH)
    expect(frames(moved.slide)).toEqual(
      Array(2).fill(FRAME.replace('914400', `${914400 + 40 * 6350}`)),
    )
    const hidden = await edited((el) => (el.hidden = true), other)
    expect(hidden.saved.notice).toEqual([])
    expect(hidden.slide).toContain(MATH)
    expect(hidden.slide.match(/<p:cNvPr\b[^>]*name="Maths" hidden="1"/g)).toHaveLength(2)
    const copied = await edited(
      (el, page) => page.push({ ...structuredClone(el), id: 'copy' }),
      other,
    )
    expect(copied.saved.notice).toEqual([{ page: 0, kind: 'equation', element: 'Maths' }])
  })

  it('a deleted equation box is no loss to tell', async () => {
    const { saved, slide } = await edited((el, page) => page.splice(page.indexOf(el), 1))
    expect(slide).not.toContain('m:oMath')
    expect(saved.notice).toEqual([])
  })
})

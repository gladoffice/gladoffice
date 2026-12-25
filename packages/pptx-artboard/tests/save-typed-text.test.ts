// SPDX-License-Identifier: Apache-2.0
// Typing into a text box saves only its text (docs/spec/pptx-mapping.md, Saving onto the
// original): what the model does not hold stays. Built after the real files the round trip
// (tools/roundtrip) found losses in: tdf139618_WordArtBitmapFill.pptx (letters filled with a
// picture) and Chart_2D+Animation (an animation on the box typed into).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import type { TextElement } from '@gladoffice/artboard/model'
import { importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const read = (path: string) => new Uint8Array(readFileSync(resolve(repo, path)))
const SLIDE = 'ppt/slides/slide1.xml'
const RELS = 'ppt/slides/_rels/slide1.xml.rels'

const letters =
  '<a:rPr lang="en-US" sz="4000"><a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="rId9"/>' +
  '<a:srcRect/><a:tile tx="0" ty="0" sx="100000" sy="100000" flip="none" algn="tl"/></a:blipFill>' +
  '<a:latin typeface="Arial Black"/></a:rPr>'
const WORDART =
  '<p:sp><p:nvSpPr><p:cNvPr id="40" name="WordArt"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
  '<p:spPr><a:xfrm><a:off x="914400" y="3657600"/><a:ext cx="7315200" cy="1828800"/></a:xfrm>' +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>' +
  '<p:txBody><a:bodyPr wrap="square"><a:prstTxWarp prst="textDeflateInflate"><a:avLst/></a:prstTxWarp>' +
  '<a:spAutoFit/></a:bodyPr><a:lstStyle/>' +
  `<a:p><a:pPr algn="ctr"/><a:r>${letters}<a:t>Happy</a:t></a:r></a:p>` +
  `<a:p><a:pPr algn="ctr"/><a:r>${letters}<a:t>Birthday &amp; more</a:t></a:r></a:p></p:txBody></p:sp>`
const TIMING =
  '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"/></p:par>' +
  '</p:tnLst><p:bldLst><p:bldP spid="40" grpId="0" build="p"/></p:bldLst></p:timing>'

/** a title placeholder whose three runs the import joins (Chart_2D+Animation (Box In, …).pptx) */
const TITLE =
  '<p:sp><p:nvSpPr><p:cNvPr id="40" name="Rectangle 3"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>' +
  '<p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr><a:normAutofit fontScale="90000"/>' +
  '</a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" dirty="0" smtClean="0"/><a:t>Chart (2D) + Box In </a:t></a:r>' +
  '<a:r><a:rPr lang="en-US" smtClean="0"/><a:t>(by element </a:t></a:r>' +
  '<a:r><a:rPr lang="en-US" dirty="0" smtClean="0"/><a:t>in category)</a:t></a:r>' +
  '<a:endParaRPr lang="en-US" dirty="0"/></a:p></p:txBody></p:sp>'

/** bold "Q1" then plain "1 sales", and a second paragraph */
const SALES =
  '<p:sp><p:nvSpPr><p:cNvPr id="40" name="Sales"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
  '<p:spPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="7315200" cy="1828800"/></a:xfrm>' +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>' +
  '<a:p><a:r><a:rPr lang="en-US" sz="2400" b="1"/><a:t>Q1</a:t></a:r>' +
  '<a:r><a:rPr lang="en-US" sz="2400"/><a:t>1 sales</a:t></a:r></a:p>' +
  '<a:p><a:r><a:rPr lang="en-US" sz="2400"/><a:t>Second</a:t></a:r></a:p></p:txBody></p:sp>'

/** the chart deck's slide with `shape` and an animation built by paragraph on it */
function deck(shape = WORDART): Uint8Array {
  const zip = unzipSync(read('fixtures/generated/chart-deck.pptx'))
  zip[SLIDE] = strToU8(
    strFromU8(zip[SLIDE]!)
      .replace('</p:spTree>', `${shape}</p:spTree>`)
      .replace('</p:clrMapOvr>', `</p:clrMapOvr>${TIMING}`),
  )
  zip[RELS] = strToU8(
    strFromU8(zip[RELS]!).replace(
      '</Relationships>',
      '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/letters.png"/></Relationships>',
    ),
  )
  zip['ppt/media/letters.png'] = read('apps/web/public/icon-192.png')
  const types = '[Content_Types].xml'
  zip[types] = strToU8(
    strFromU8(zip[types]!).replace(
      '<Default Extension="xml"',
      '<Default Extension="png" ContentType="image/png"/><Default Extension="xml"',
    ),
  )
  return zipSync(zip)
}

const shapesOf = (slide: string) =>
  [...slide.matchAll(/<p:(sp|pic|graphicFrame|grpSp|cxnSp)>[\s\S]*?<\/p:\1>/g)].map((m) => m[0])

describe('typing into a text box', () => {
  it('keeps its picture-filled letters, its animation and every other shape byte for byte', async () => {
    const bytes = deck()
    const before = strFromU8(unzipSync(bytes)[SLIDE]!)
    expect(before).toContain(TIMING)
    const { doc, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    const box = doc.pages[0]!.elements.find(
      (e): e is TextElement => e.type === 'text' && e.text.startsWith('Happy'),
    )!
    box.text = `Very ${box.text}`
    const run = box.paragraphs?.[0]?.runs[0]
    if (run) run.text = `Very ${run.text}`

    const saved = unzipSync((await savePptxOnto(doc, base)).bytes)
    const slide = strFromU8(saved[SLIDE]!)
    expect(saved['ppt/media/letters.png']).toBeDefined()
    expect(slide).toContain(WORDART.replace('<a:t>Happy', '<a:t>Very Happy'))
    expect(slide).toContain(TIMING)
    const others = (xml: string) => shapesOf(xml).filter((s) => !s.includes('name="WordArt"'))
    expect(others(slide)).toEqual(others(before))
  })

  it('keeps a title placeholder and its runs when the import joined them', async () => {
    const bytes = deck(TITLE)
    const { doc, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    const title = doc.pages[0]!.elements.find(
      (e): e is TextElement => e.type === 'text' && e.text.startsWith('Chart (2D)'),
    )!
    const typed = (t: string) => t.replace('element ', 'elements ')
    title.text = typed(title.text)
    for (const run of title.paragraphs?.[0]?.runs ?? []) run.text = typed(run.text)

    const slide = strFromU8(unzipSync((await savePptxOnto(doc, base)).bytes)[SLIDE]!)
    expect(slide).toContain(TITLE.replace('(by element ', '(by elements '))
    expect(slide).toContain(TIMING)
  })

  /** the Sales box opened, `edit` done to its paragraphs' runs, saved: the slide's XML */
  async function editSales(edit: (runs: { text: string }[][]) => void) {
    const bytes = deck(SALES)
    const { doc, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    const box = doc.pages[0]!.elements.find(
      (e): e is TextElement => e.type === 'text' && e.text.startsWith('Q1'),
    )!
    const runs = box.paragraphs!.map((p) => p.runs)
    expect(runs.map((p) => p.map((r) => r.text))).toEqual([['Q1', '1 sales'], ['Second']])
    edit(runs)
    box.text = runs.map((p) => p.map((r) => r.text).join('')).join('\n')
    return strFromU8(unzipSync((await savePptxOnto(doc, base)).bytes)[SLIDE]!)
  }

  it('types into the run typed into when the next run starts with the same letters', async () => {
    const slide = await editSales((runs) => (runs[0]![0]!.text = 'Q11'))
    expect(slide).toContain(SALES.replace('<a:t>Q1</a:t>', '<a:t>Q11</a:t>'))
    expect(slide).toContain(TIMING)
  })

  it('gives a letter that went from one run to the next the look it has there', async () => {
    const slide = await editSales((runs) => {
      runs[0]![0]!.text = 'Q11'
      runs[0]![1]!.text = ' sales'
      runs[1]![0]!.text = 'Second!'
    })
    const run = (text: string, bold = '') =>
      `<a:r><a:rPr lang="en-US" sz="2400"${bold}/><a:t>${text}</a:t></a:r>`
    expect(slide).toContain(run('Q1', ' b="1"') + run('1', ' b="1"') + run(' sales'))
    expect(slide).toContain(run('Second!'))
    expect(slide).toContain(TIMING)
  })
})

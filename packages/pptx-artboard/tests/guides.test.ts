// SPDX-License-Identifier: Apache-2.0
// Ruler guides in PowerPoint files (docs/spec/editors.md, Slides rail and views).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDocument } from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const business = () =>
  new Uint8Array(
    readFileSync(resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')),
  )

describe('guides', () => {
  it('guides round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Guides' })
    doc.guides = [
      { orient: 'v', pos: 960 },
      { orient: 'h', pos: 300 },
    ]
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const view = strFromU8(unzipSync(bytes)['ppt/viewProps.xml']!)
    expect(view).toContain('<p:guideLst><p:guide pos="3840"/><p:guide orient="horz" pos="1200"/>')
    const { doc: back } = await importPptx(bytes)
    expect(back.guides).toEqual(doc.guides)
  })

  it("a deck's view guides import, and save only when they changed", async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    // the fixture's horizontal and vertical centre guides (4:3, 10 × 7.5 inches)
    expect(doc.guides).toEqual([
      { orient: 'h', pos: 540 },
      { orient: 'v', pos: 720 },
    ])
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const view = (b: Uint8Array) => strFromU8(unzipSync(b)['ppt/viewProps.xml']!)
    expect(view((await savePptxOnto(doc, base)).bytes)).toBe(view(original))
    doc.guides = [{ orient: 'v', pos: 100 }]
    const saved = (await savePptxOnto(doc, base)).bytes
    expect((await importPptx(saved)).doc.guides).toEqual([{ orient: 'v', pos: 100 }])
  })

  it('p15:sldGuideLst imports when the view has no guides', async () => {
    const zip = unzipSync(business())
    zip['ppt/viewProps.xml'] = strToU8(
      strFromU8(zip['ppt/viewProps.xml']!).replace(/<p:guideLst>[\s\S]*?<\/p:guideLst>/, ''),
    )
    zip['ppt/presentation.xml'] = strToU8(
      strFromU8(zip['ppt/presentation.xml']!).replace(
        '</p:presentation>',
        '<p:extLst><p:ext uri="{EFAFB233-063F-42B5-8137-9DF3F51BA10A}"><p15:sldGuideLst xmlns:p15="http://schemas.microsoft.com/office/powerpoint/2012/main"><p15:guide id="1" orient="horz" pos="1000"/></p15:sldGuideLst></p:ext></p:extLst></p:presentation>',
      ),
    )
    const { doc } = await importPptx(zipSync(zip))
    expect(doc.guides).toEqual([{ orient: 'h', pos: 250 }])
  })

  /** The fixture with PowerPoint 2013's guides in presentation.xml and none in the view. */
  const p15Deck = () => {
    const zip = unzipSync(business())
    zip['ppt/viewProps.xml'] = strToU8(
      strFromU8(zip['ppt/viewProps.xml']!).replace(/<p:guideLst>[\s\S]*?<\/p:guideLst>/, ''),
    )
    zip['ppt/presentation.xml'] = strToU8(
      strFromU8(zip['ppt/presentation.xml']!).replace(
        '</p:presentation>',
        '<p:extLst><p:ext uri="{EFAFB233-063F-42B5-8137-9DF3F51BA10A}">' +
          '<p15:sldGuideLst xmlns:p15="http://schemas.microsoft.com/office/powerpoint/2012/main">' +
          '<p15:guide id="1" orient="horz" pos="2160" userDrawn="1"><p15:clr><a:srgbClr val="A4A3A4"/></p15:clr></p15:guide>' +
          '<p15:guide id="2" pos="2880" userDrawn="1"><p15:clr><a:srgbClr val="A4A3A4"/></p15:clr></p15:guide>' +
          '</p15:sldGuideLst></p:ext></p:extLst></p:presentation>',
      ),
    )
    return zipSync(zip)
  }
  const p15List = (bytes: Uint8Array) =>
    /<p15:sldGuideLst\b[\s\S]*?<\/p15:sldGuideLst>/.exec(
      strFromU8(unzipSync(bytes)['ppt/presentation.xml']!),
    )?.[0]

  it('moved guides are written to p15:sldGuideLst too', async () => {
    const bytes = p15Deck()
    const { doc, source } = await importPptx(bytes)
    expect(doc.guides).toEqual([
      { orient: 'h', pos: 540 },
      { orient: 'v', pos: 720 },
    ])
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    doc.guides = [{ orient: 'h', pos: 100 }]
    const saved = (await savePptxOnto(doc, base)).bytes
    expect(p15List(saved)).toContain(
      '<p15:guide id="1" orient="horz" pos="400" userDrawn="1"><p15:clr><a:srgbClr val="A4A3A4"/></p15:clr></p15:guide>',
    )
    expect(p15List(saved)).not.toContain('pos="2880"')
    expect((await importPptx(saved)).doc.guides).toEqual([{ orient: 'h', pos: 100 }])
    if (xmllintAvailable()) expect(await validatePptx(saved)).toEqual([])
  })

  it('removing every guide removes p15:sldGuideLst too', async () => {
    const bytes = p15Deck()
    const { doc, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    delete doc.guides
    const saved = (await savePptxOnto(doc, base)).bytes
    expect(p15List(saved)).toBeUndefined()
    expect(strFromU8(unzipSync(saved)['ppt/presentation.xml']!)).not.toContain(
      '<p:extLst></p:extLst>',
    )
    expect((await importPptx(saved)).doc.guides).toBeUndefined()
    if (xmllintAvailable()) expect(await validatePptx(saved)).toEqual([])
  })
})

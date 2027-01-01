// SPDX-License-Identifier: Apache-2.0
// Text box options (docs/spec/editors.md, Text box options; parity rows 200, 201).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createText,
  type ArtboardDocument,
  type TextElement,
} from '@gladoffice/artboard/model'
import { addElement, createBlankPptx, openPptx, savePptx } from '@gladoffice/pptx-engine'
import { exportPptx, importPptx } from '../src/index'

const slideXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)

async function roundTrip(doc: ArtboardDocument) {
  const { validatePptx, xmllintAvailable } =
    await import('../../../tools/ooxml-validate/validate-pptx.mjs')
  const { bytes } = await exportPptx(doc)
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
  const back = (await importPptx(bytes)).doc.pages[0]!.elements as TextElement[]
  return { bytes, back }
}

it('Korean text is tagged as Korean, so that PowerPoint keeps its words whole', async () => {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Korean' })
  doc.pages[0]!.elements.push(
    createText({ text: '새로운 계절의 시작' }),
    createText({ text: '新的季节', y: 300 }),
    // one run, which the script fallback splits
    createText({ text: '한국어 안내 English', fontFamily: 'Inter', y: 500 }),
  )
  const { bytes } = await roundTrip(doc)
  const [korean = '', chinese = '', mixed = ''] = slideXml(bytes).split('</p:sp>')
  const english = mixed.split('<a:r>').find((run) => run.includes('English'))
  expect(mixed).toContain(' lang="ko-KR"')
  expect(english).toBeDefined()
  expect(english).not.toContain('lang=')
  const tags = (xml: string) => xml.match(/ lang="[^"]*"/g) ?? []
  const spoken = korean.split('<a:r>').filter((run) => /[가-힣]/.test(run))
  expect(spoken.length).toBeGreaterThan(0)
  for (const run of spoken) expect(tags(run)).toEqual([' lang="ko-KR"'])
  expect(chinese).toContain('新的季节')
  expect(tags(chinese)).toEqual([])
})

describe('text box options', () => {
  it('shrink autofit round-trips through PowerPoint with nominal sizes', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Shrink' })
    doc.pages[0]!.elements.push(
      createText({
        text: 'A long title that does not fit',
        fontSize: 80,
        width: 600,
        height: 120,
        autoHeight: false,
        autofit: 'shrink',
        fontScale: 0.625,
        lnSpcReduction: 0.2,
      }),
    )
    const { bytes, back } = await roundTrip(doc)
    expect(slideXml(bytes)).toContain('<a:normAutofit fontScale="62500" lnSpcReduction="20000"/>')
    expect(back[0]).toMatchObject({
      autofit: 'shrink',
      fontScale: 0.625,
      lnSpcReduction: 0.2,
      fontSize: 80,
      autoHeight: false,
    })
    // a shrinking box at full size writes a bare normAutofit
    const shrinking = doc.pages[0]!.elements[0] as TextElement
    delete shrinking.fontScale
    delete shrinking.lnSpcReduction
    const plain = await roundTrip(doc)
    expect(slideXml(plain.bytes)).toContain('<a:normAutofit/>')
    expect(plain.back[0]).toMatchObject({ autofit: 'shrink', fontSize: 80 })
    expect(plain.back[0]!.fontScale).toBeUndefined()
  })

  it('text takes the letter spacing of its list style', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Spacing' })
    doc.pages[0]!.elements.push(createText({ text: 'Spaced', fontSize: 40 }))
    const zip = unzipSync((await exportPptx(doc)).bytes)
    const xml = strFromU8(zip['ppt/slides/slide1.xml']!)
    const style = '<a:lstStyle><a:lvl1pPr><a:defRPr spc="-100"/></a:lvl1pPr></a:lstStyle>'
    const styled = xml.replace(/<a:lstStyle\/>(?=(?:(?!<a:lstStyle\/>)[\s\S])*Spaced)/, style)
    expect(styled).not.toBe(xml)
    zip['ppt/slides/slide1.xml'] = strToU8(styled)
    const [text] = (await importPptx(zipSync(zip))).doc.pages[0]!.elements as TextElement[]
    expect(text!.letterSpacing).toBe(-0.05)
  })

  it("a placeholder's inherited spacing is the one its text has", async () => {
    const deck = resolve(
      import.meta.dirname,
      '../../pptx-engine/tests/fixtures/01_standard_business.pptx',
    )
    const zip = unzipSync(new Uint8Array(readFileSync(deck)))
    const part = 'ppt/slides/slide1.xml'
    const xml = strFromU8(zip[part]!)
    const spaced = xml.replace(
      '<a:lstStyle/>',
      '<a:lstStyle><a:lvl1pPr><a:defRPr sz="3600" spc="100"/></a:lvl1pPr></a:lstStyle>',
    )
    expect(spaced).not.toBe(xml)
    zip[part] = strToU8(spaced)
    const { doc } = await importPptx(zipSync(zip))
    const title = doc.pages[0]!.elements[0] as TextElement
    // a layout change replaces a value equal to the inherited one (layouts.ts)
    expect(title.letterSpacing).toBeCloseTo(1 / 36, 4)
    expect(title.paragraphs![0]!.inherited!.letterSpacing).toBe(title.letterSpacing)
  })

  it('internal margins and wrap round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Margins' })
    doc.pages[0]!.elements.push(
      createText({
        text: 'One long line that stays on one line',
        x: 200,
        y: 100,
        width: 400,
        insets: { l: 20, t: 10, r: 30, b: 40 },
        wrap: false,
      }),
    )
    const { bytes, back } = await roundTrip(doc)
    expect(slideXml(bytes)).toMatch(
      /<a:bodyPr wrap="none" rtlCol="0" lIns="127000" tIns="63500" rIns="190500" bIns="254000"/,
    )
    expect(back[0]).toMatchObject({
      x: 200,
      y: 100,
      width: 400,
      insets: { l: 20, t: 10, r: 30, b: 40 },
      wrap: false,
    })
  })

  it('a PowerPoint text box keeps its box and default margins', async () => {
    const opened = await openPptx(await createBlankPptx())
    addElement(opened.deck.slides[0]!, {
      kind: 'textbox',
      offset: { x: 635000, y: 635000, cx: 3810000, cy: 635000 },
      paragraphs: [{ runs: [{ text: 'Hello', fontSize: 18 }] }],
    })
    const doc = (await importPptx(await savePptx(opened))).doc
    const el = doc.pages[0]!.elements.find((e) => e.type === 'text') as TextElement
    // 0.1" and 0.05" at 6350 EMU a px
    expect(el).toMatchObject({ x: 100, y: 100, width: 600 })
    expect(el.insets).toEqual({ l: 14.4, t: 7.2, r: 14.4, b: 7.2 })
    expect(el.wrap).toBeUndefined()
  })

  it('a WordArt outline and shadow round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'WordArt' })
    doc.pages[0]!.elements.push(
      createText({
        text: 'WordArt',
        fontSize: 96,
        color: '#ffffff',
        strokeColor: '#4472c4',
        strokeWidth: 2,
        shadow: { x: 4, y: 4, blur: 5.33, color: '#00000066' },
      }),
    )
    const { back } = await roundTrip(doc)
    expect(back[0]).toMatchObject({
      color: '#ffffff',
      strokeColor: '#4472c4',
      strokeWidth: 2,
      shadow: { x: 4, y: 4, color: '#00000066' },
    })
  })

  it('WordArt warps round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Warp' })
    doc.pages[0]!.elements.push(
      createText({
        text: 'Arched',
        autoHeight: false,
        height: 300,
        warp: { preset: 'textArchUp', adj: { adj: 10800000 } },
      }),
      createText({ y: 600, text: 'Inflated', warp: { preset: 'textInflate' } }),
    )
    const { bytes, back } = await roundTrip(doc)
    expect(slideXml(bytes)).toContain(
      '<a:prstTxWarp prst="textArchUp"><a:avLst><a:gd name="adj" fmla="val 10800000"/></a:avLst></a:prstTxWarp>',
    )
    expect(back[0]).toMatchObject({
      warp: { preset: 'textArchUp', adj: { adj: 10800000 } },
      autoHeight: false,
    })
    expect(back[1]!.warp).toEqual({ preset: 'textInflate' })
  })

  it('right-to-left paragraphs round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'RTL' })
    doc.pages[0]!.elements.push(
      createText({
        text: 'Hello\nمرحبا',
        paragraphs: [
          { runs: [{ text: 'Hello' }] },
          { runs: [{ text: 'مرحبا' }], rtl: true, align: 'right' },
        ],
      }),
    )
    const { bytes, back } = await roundTrip(doc)
    expect(slideXml(bytes)).toMatch(/<a:pPr[^>]* rtl="1"/)
    expect(back[0]!.paragraphs!.map((p) => !!p.rtl)).toEqual([false, true])
  })

  it("a right-to-left list opens on PowerPoint's side, its bullets measured from the right", async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'RTL list' })
    doc.pages[0]!.elements.push(createText({ text: 'مرحبا', listStyle: 'bullet', width: 900 }))
    const { bytes } = await exportPptx(doc)
    /** the list as it opens with these attributes on its paragraph */
    const opened = async (attributes: string) => {
      const files = unzipSync(bytes)
      const xml = slideXml(bytes).replace(
        /<a:pPr[^>]*>/,
        `<a:pPr marL="342900" indent="-342900" rtl="1"${attributes}>`,
      )
      files['ppt/slides/slide1.xml'] = strToU8(xml)
      const el = (await importPptx(zipSync(files))).doc.pages[0]!.elements[0] as TextElement
      const [p] = el.paragraphs!
      return { align: p!.align ?? el.align, x: p!.marker!.x, indent: p!.marker!.indent }
    }
    // PowerPoint's `algn` is the side on the page, whatever the direction; without one the
    // text starts at the right. 342900 EMU are 54 px
    expect(await opened('')).toEqual({ align: 'right', x: 0, indent: 54 })
    expect(await opened(' algn="r"')).toEqual({ align: 'right', x: 0, indent: 54 })
    expect(await opened(' algn="l"')).toEqual({ align: 'left', x: 0, indent: 54 })
  })
})

// SPDX-License-Identifier: Apache-2.0
/**
 * XML allows either quote around an attribute value. A patch that strips or replaces an
 * attribute but only matched the double-quoted form left a single-quoted one in place
 * next to the value it wrote: a duplicate attribute, which is not well-formed XML.
 */
import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import { XMLValidator } from 'fast-xml-parser'
import {
  addPicture,
  addTable,
  createBlankPptx,
  getSlideAdvanceTime,
  getSlideHidden,
  mergeTableCells,
  openPptx,
  replacePictureBytes,
  savePptx,
  setElementFont,
  setElementParagraphFormat,
  setElementTextAnchor,
  setElementTextBodyProps,
  setSlideAdvanceTime,
  setSlideHidden,
  setTableCellAnchor,
} from '../src/index'
import { hasContentTypeDefault } from '../src/xml-utils'
import { readFileSync } from 'node:fs'
import { addSlideComment, getSlideComments } from '../src/comments'
import { getSlideAnimations, setSlideAnimations } from '../src/animation'
import { listSlideLayouts } from '../src/layout'
import { listMasterParts } from '../src/master-edit'
import { collectExplicitColors } from '../src/theme-apply'

const PNG_1PX = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
)
const GIF_1PX = Uint8Array.from(
  Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'),
)
const OFF = { x: 914400, y: 914400, cx: 1828800, cy: 914400 }

const TEXT =
  '<p:sp><p:nvSpPr><p:cNvPr id="90" name="probe"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
  '<p:spPr><a:xfrm><a:off x="100" y="100"/><a:ext cx="1000" cy="1000"/></a:xfrm>' +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' +
  '<p:txBody><a:bodyPr anchor="t" wrap="none" lIns="0"/><a:lstStyle/>' +
  '<a:p><a:pPr algn="l"/><a:r><a:rPr lang="en-US" b="0" i="0" sz="1800"/><a:t>hello</a:t></a:r></a:p>' +
  '</p:txBody></p:sp>'

/** every attribute of every tag in single quotes */
const singleQuoted = (xml: string) =>
  xml.replace(/<[^?!/][^>]*>/g, (tag) => tag.replace(/="([^"']*)"/g, "='$1'"))

/** the open tags that carry an attribute twice */
const repeated = (xml: string) =>
  [...xml.matchAll(/<[^?!/][^>]*>/g)].flatMap(([tag]) => {
    const names = [...tag.matchAll(/\s([\w:]+)\s*=/g)].map((m) => m[1])
    return new Set(names).size === names.length ? [] : [tag]
  })

/** a deck with a text box, a picture, a table and a timed transition, its slide XML
 * (and the slide's rels and the content types) written with single quotes */
async function singleQuotedDeck() {
  const blank = await openPptx(await createBlankPptx())
  addPicture(blank, blank.deck.slides[0]!, { bytes: PNG_1PX, ext: 'png', offset: { ...OFF } })
  // a table whose first cell already spans two columns and has an anchor
  const t = addTable(blank, 0, { rows: 2, cols: 3, offset: { ...OFF, y: 3 * OFF.y } })!
  const m = mergeTableCells(blank, 0, t.elementId, { kind: 'merge-right', row: 0, col: 0 })!
  setTableCellAnchor(m.slide, m.elementId, 0, 0, 'middle')
  const zip = await JSZip.loadAsync(await savePptx(blank))
  const slide = 'ppt/slides/slide1.xml'
  let xml = await zip.file(slide)!.async('string')
  xml = xml.replace('</p:spTree>', `${TEXT}</p:spTree>`)
  xml = xml.replace(/<p:sld\b[^>]*/, (open) => `${open} show="1"`)
  xml = xml.replace('</p:sld>', '<p:transition advTm="3000"/></p:sld>')
  zip.file(slide, singleQuoted(xml))
  for (const part of ['ppt/slides/_rels/slide1.xml.rels', '[Content_Types].xml'])
    zip.file(part, singleQuoted(await zip.file(part)!.async('string')))
  const opened = await openPptx(await zip.generateAsync({ type: 'nodebuffer' }))
  return { opened, slide: opened.deck.slides[0]! }
}

describe('patches of single-quoted attributes', () => {
  it('editing a slide written with single quotes keeps its XML well-formed', async () => {
    const { opened, slide } = await singleQuotedDeck()
    expect(getSlideHidden(slide)).toBe(false)
    expect(getSlideAdvanceTime(slide)).toBe(3000)
    const text = slide.elements.find((e) => e.type !== 'picture' && e.type !== 'table')!
    const pic = slide.elements.find((e) => e.type === 'picture')!
    const table = slide.elements.find((e) => e.type === 'table')!

    setSlideHidden(slide, true)
    setSlideAdvanceTime(slide, 5000)
    expect(setElementTextAnchor(slide, text.id, 'middle')).toBe(true)
    expect(setElementTextBodyProps(slide, text.id, { wrap: true, insets: { l: 9144 } })).toBe(true)
    expect(setElementFont(slide, text.id, { bold: true, italic: true, fontSizePt: 24 })).toBe(true)
    expect(setElementParagraphFormat(slide, text.id, { align: 'center' })).toBe(true)
    expect(setTableCellAnchor(slide, table.id, 0, 0, 'bottom')).toBe(true)
    expect(replacePictureBytes(opened, slide, pic.id, GIF_1PX, 'gif')).toBe(true)
    expect(mergeTableCells(opened, 0, table.id, { kind: 'merge-right', row: 0, col: 0 })).not.toBe(
      null,
    )

    const zip = await JSZip.loadAsync(await savePptx(opened))
    const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
    expect(repeated(xml)).toEqual([])
    expect(XMLValidator.validate(xml)).toBe(true)
    const tag = (re: RegExp, from = xml) => re.exec(from)![0]
    const probe = xml.slice(xml.search(/name=["']probe["']/))
    const tbl = xml.slice(xml.indexOf('<a:tbl>'))
    expect(tag(/<p:sld\b[^>]*>/)).toMatch(/\sshow="0"/)
    expect(tag(/<p:transition\b[^>]*>/)).toMatch(/\sadvTm="5000"/)
    expect(tag(/<a:bodyPr\b[^>]*>/, probe)).toMatch(/\sanchor="ctr"/)
    expect(tag(/<a:bodyPr\b[^>]*>/, probe)).toMatch(/\swrap="square"/)
    expect(tag(/<a:pPr\b[^>]*>/, probe)).toMatch(/\salgn="ctr"/)
    expect(tag(/<a:rPr\b[^>]*>/, probe)).toMatch(/\sb="1"/)
    expect(tag(/<a:rPr\b[^>]*>/, probe)).toMatch(/\ssz="2400"/)
    expect(tag(/<a:tcPr\b[^>]*>/, tbl)).toMatch(/\sanchor="b"/)
    // the merge widened the cell that spanned two columns to all three
    expect(tag(/<a:tc\b[^>]*>/, tbl)).toMatch(/\sgridSpan="3"/)
    expect(tag(/<a:blip\b[^>]*>/)).not.toContain("'")
    const types = await zip.file('[Content_Types].xml')!.async('string')
    expect(types.match(/Extension=["']png["']/gi)).toHaveLength(1)
    expect(types.match(/Extension=["']gif["']/gi)).toHaveLength(1)

    const reopened = await openPptx(await savePptx(opened))
    expect(getSlideHidden(reopened.deck.slides[0]!)).toBe(true)
  })

  it('a content type Default is found in either quote style and any case', () => {
    const types = `<Types><Default ContentType='image/png' Extension='PNG'/></Types>`
    expect(hasContentTypeDefault(types, 'png')).toBe(true)
    expect(hasContentTypeDefault(types, 'gif')).toBe(false)
  })
})

describe('reads of single-quoted attributes', () => {
  it('comments, animations, layout and master names, colours and footers read the same in either quote style', async () => {
    const opened = await openPptx(
      new Uint8Array(
        readFileSync(new URL('./fixtures/01_standard_business.pptx', import.meta.url)),
      ),
    )
    addSlideComment(opened, 0, { author: "Ann O'Neil", initials: 'AO', text: 'check' })
    const slide = opened.deck.slides[0]!
    const spid = Number(
      /<p:cNvPr\b[^>]*\bid="(\d+)"/.exec(slide.elements[0]!.anchor.originalXml)![1],
    )
    setSlideAnimations(slide, [
      { spid, effect: 'fade', trigger: 'onClick', durationMs: 700, delayMs: 250 },
    ])
    const zip = await JSZip.loadAsync(await savePptx(opened))
    // footer, date and slide number on, a coloured shape on the slide
    const master = 'ppt/slideMasters/slideMaster1.xml'
    zip.file(
      master,
      (await zip.file(master)!.async('string')).replace(
        '<p:txStyles>',
        '<p:hf hdr="0" ftr="1" sldNum="1" dt="1"/><p:txStyles>',
      ),
    )
    const before = await zip.generateAsync({ type: 'uint8array' })
    for (const name of Object.keys(zip.files))
      if (/\.(xml|rels)$/.test(name))
        zip.file(name, singleQuoted(await zip.file(name)!.async('string')))
    const after = await zip.generateAsync({ type: 'uint8array' })
    const read = async (bytes: Uint8Array) => {
      const o = await openPptx(bytes)
      const s = o.deck.slides[0]!
      return {
        comments: getSlideComments(o.archive, s.path).map(({ author, text }) => [author, text]),
        animations: getSlideAnimations(s).map(({ effect, durationMs, delayMs }) => [
          effect,
          durationMs,
          delayMs,
        ]),
        layouts: listSlideLayouts(o.archive).map((l) => [l.name, l.layoutType, l.placeholders]),
        masters: listMasterParts(o.archive).map((p) => p.name),
        colours: [
          ...collectExplicitColors(o.deck.slides.map((x) => o.archive.readText(x.path) ?? '')),
        ],
        footers: (s.decorations ?? []).map((d) => (d as { placeholder?: string }).placeholder),
      }
    }
    const want = await read(before)
    expect(want.comments).toEqual([["Ann O'Neil", 'check']])
    expect(want.animations.length).toBe(1)
    expect(want.footers.filter(Boolean).length).toBeGreaterThan(0)
    expect(await read(after)).toEqual(want)
  })
})

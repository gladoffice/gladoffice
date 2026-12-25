// SPDX-License-Identifier: Apache-2.0
/**
 * Insert > Header, Footer and Page Number act on the page of the caret, and a page number joins
 * what a header holds (docs-insert-ui.md, Headers and footers).
 */
import {
  PAGE_MARK,
  parseDocx,
  readSections,
  TOTAL_PAGES_MARK,
  type HfParagraph,
} from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { flushSync } from 'svelte'
import { expect, it } from 'vitest'
import { buildDocx, TINY_PNG_BASE64 } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { fixture } from './helpers/agent-controller-fixture'

type Controller = Awaited<ReturnType<typeof fixture>>['controller']

/** six sections, each with a header of its own and no footer, a page each; the caret in `at` */
async function sections(at: number) {
  const opened = await fixture('09-sections-orientation.docx')
  const { controller: c } = opened
  const infos = readSections(c.doc!.parsed)
  expect(infos).toHaveLength(6)
  const first = infos[at]!.firstBlockIndex
  c.editor.state.doc.forEach((node, pos) => {
    if (node.attrs.docxIndex === first) c.editor.commands.setTextSelection(pos + 1)
  })
  c.pageLayoutRef.current = {
    blocks: (Array.from(c.editor.view.dom.children) as HTMLElement[]).flatMap((el) => {
      const docxIndex = Number(el.dataset.idx)
      const section = infos.findIndex((info) => docxIndex <= info.lastBlockIndex)
      return el.dataset.idx ? [{ el, docxIndex, top: section * 1000, height: 10 }] : []
    }),
    slices: infos.map((_, section) => ({
      start: section * 1000,
      end: section * 1000 + 900,
      section,
    })),
    sections: infos,
  }
  flushSync()
  return opened
}
const act = (c: Controller, action: Parameters<Controller['ribbonActions']['onHfAction']>[0]) => {
  c.ribbonActions.onHfAction(action)
  flushSync()
}
const texts = (c: Controller, kind: 'header' | 'footer', variant: 'default' | 'even' = 'default') =>
  [0, 1, 2, 3, 4, 5].map((si) => {
    const { value } = c.hfResolveAt(si, kind, variant)
    return value?.paras?.map((p) => p.runs.map((r) => r.text).join('')) ?? []
  })

it("a page number goes above what the header of the caret's section holds, in its section only", async () => {
  const { controller: c, serialize } = await sections(2)
  const before = texts(c, 'header')
  expect(before[2]!.join('')).not.toBe('')
  act(c, { type: 'pageNumber', kind: 'header', align: 'center' })
  const numbered = before.map((paras, i) => (i === 2 ? [PAGE_MARK, ...paras] : paras))
  expect(texts(c, 'header')).toEqual(numbered)
  // another place takes the number along, not a second one
  act(c, { type: 'pageNumber', kind: 'header', align: 'right' })
  expect(texts(c, 'header')).toEqual(numbered)
  expect(c.hfResolveAt(2, 'header', 'default').value!.paras![0]!.align).toBe('right')

  const saved = await parseDocx((await serialize()).bytes)
  const parts = readSections(saved).map((s) => saved.hfParts![s.headerRefs.default!]!)
  expect(parts.map((p) => p.hasPageNumber)).toEqual([false, false, true, false, false, false])
  expect(parts[2]!.paras.map((p) => p.runs.map((r) => r.text).join(''))).toEqual(numbered[2])

  act(c, { type: 'removePageNumbers' })
  expect(texts(c, 'header')).toEqual(before)
})

const run = (inner: string, rPr = '') => `<w:r>${rPr}${inner}</w:r>`
const word = (text: string) => run(`<w:t xml:space="preserve">${text}</w:t>`)
const field = (instr: string, rPr = '') =>
  run('<w:fldChar w:fldCharType="begin"/>', rPr) +
  run(`<w:instrText xml:space="preserve"> ${instr} </w:instrText>`, rPr) +
  run('<w:fldChar w:fldCharType="separate"/>', rPr) +
  run('<w:t>1</w:t>', rPr) +
  run('<w:fldChar w:fldCharType="end"/>', rPr)
const drawing = (kind: 'picture' | 'box', inner = '') => {
  const uri = 'http://schemas.openxmlformats.org/drawingml/2006/picture'
  const shape = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
  const graphic =
    kind === 'box'
      ? `<a:graphicData uri="${shape}"><wps:wsp xmlns:wps="${shape}"><wps:cNvSpPr txBox="1"/><wps:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent>${inner}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData>`
      : `<a:graphicData uri="${uri}"><pic:pic xmlns:pic="${uri}"><pic:nvPicPr><pic:cNvPr id="0" name="i.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="457200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData>`
  return run(
    `<w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="7" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="914400" cy="457200"/><wp:wrapNone/><wp:docPr id="7" name="o7"/><a:graphic>${graphic}</a:graphic></wp:anchor></w:drawing>`,
  )
}
const inlineLogo = drawing('picture')
  .replace(/<wp:anchor.*?(<wp:extent[^>]*>)<wp:wrapNone\/>/, '<wp:inline>$1')
  .replace('</wp:anchor>', '</wp:inline>')
const para = (inner: string) => `<w:p>${inner}</w:p>`
const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** a document of one paragraph whose header is `xml` */
async function withHeader(xml: string) {
  const bytes = await buildDocx({
    bodyXml: para(word('Words')),
    sectPrExtra: '<w:headerReference w:type="default" r:id="rId50"/>',
    extraRels: `<Relationship Id="rId50" Type="${RELS}/header" Target="header1.xml"/>`,
    extraParts: [
      {
        path: 'word/header1.xml',
        xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${RELS}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${xml}</w:hdr>`,
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
      },
      {
        path: 'word/_rels/header1.xml.rels',
        xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELS}/image" Target="media/logo.png"/></Relationships>`,
        contentType: 'application/vnd.openxmlformats-package.relationships+xml',
      },
    ],
    binaryParts: [
      {
        path: 'word/media/logo.png',
        base64: TINY_PNG_BASE64,
        extension: 'png',
        contentType: 'image/png',
      },
    ],
  })
  return fixture(bytes)
}
/** each line's alignment, the box it stands in and its words; `P` and `N` are the fields */
const lines = (paras: HfParagraph[] | undefined) =>
  (paras ?? []).map(
    ({ align, txbxIndex, anchors, runs }) =>
      `${align ?? ''}${txbxIndex === undefined ? '' : ' box'}:` +
      [...(anchors ?? []), ...runs]
        .map((r) => (r.image ? '<logo>' : '') + r.text)
        .join('')
        .replaceAll(PAGE_MARK, 'P')
        .replaceAll(TOTAL_PAGES_MARK, 'N'),
  )
const heading = (text: string) => para(word(text))
it.each([
  ['an anchored logo', para(drawing('picture')), ['center:P', ':<logo>'], [':<logo>'], 1],
  ['a logo in the line', para(inlineLogo), ['center:P', ':<logo>'], [':<logo>'], 1],
  [
    'a number alone in a text box',
    para(drawing('box', para(field('PAGE')))),
    ['center:P', ':', ' box:P'],
    [':', ' box:'],
    1,
  ],
  [
    '"Page 1 of 5"',
    para(word('Page ') + field('PAGE') + word(' of ') + field('NUMPAGES')) + heading('Report'),
    ['center:Page P of N', ':Report'],
    ['center:Page  of N', ':Report'],
    0,
  ],
  [
    '"- 1 -"',
    heading('Report') + para(word('- ') + field('PAGE') + word(' -')),
    [':Report', 'center:- P -'],
    [':Report', 'center:-  -'],
    0,
  ],
])(
  'a header with %s: on the page and in the file, the number goes in and out alone',
  async (_, xml, numbered, removed, drawings) => {
    const { controller: c, serialize } = await withHeader(xml)
    const shown = () => lines(c.hfResolveAt(0, 'header', 'default').value?.paras)
    const file = async () => {
      const { bytes } = await serialize()
      const saved = await parseDocx(bytes)
      const part = await (await JSZip.loadAsync(bytes)).file('word/header1.xml')!.async('string')
      expect(part.match(/<w:drawing>/g) ?? []).toHaveLength(drawings)
      return lines(saved.hfParts!.rId50!.paras)
    }
    act(c, { type: 'pageNumber', kind: 'header', align: 'center' })
    expect(shown()).toEqual(numbered)
    expect(await file()).toEqual(numbered)
    act(c, { type: 'removePageNumbers' })
    expect(shown()).toEqual(removed)
    // an empty box is read as an ornament, without lines
    expect(await file()).toEqual(removed.filter((line) => line !== ' box:'))
  },
)

it('a number moved to another place keeps its font and the logo of its line', async () => {
  const bold = '<w:rPr><w:b/><w:color w:val="FF0000"/></w:rPr>'
  const { controller: c, serialize } = await withHeader(
    para(drawing('picture') + field('PAGE', bold)),
  )
  act(c, { type: 'pageNumber', kind: 'header', align: 'right' })
  const { paras } = c.hfResolveAt(0, 'header', 'default').value!
  expect(paras).toHaveLength(1)
  expect(paras![0]).toMatchObject({ align: 'right', runs: [{ text: PAGE_MARK, bold: true }] })
  const saved = await JSZip.loadAsync((await serialize()).bytes)
  const part = await saved.file('word/header1.xml')!.async('string')
  expect(part.match(/<w:p[ >]/g)).toHaveLength(1)
  expect(part).toContain('<w:drawing>')
  expect(part).toContain('<w:jc w:val="right"/>')
  expect(part).toContain('FF0000')
})

it('Remove Header empties the header of the section of the caret', async () => {
  const { controller: c } = await sections(4)
  const before = texts(c, 'header')
  act(c, { type: 'remove', kind: 'header' })
  expect(texts(c, 'header')).toEqual(before.map((paras, i) => (i === 4 ? [] : paras)))
})

it('sections linked to the previous one share a new footer, as in Word', async () => {
  const { controller: c } = await sections(3)
  act(c, { type: 'pageNumber', kind: 'footer', align: 'center' })
  expect(texts(c, 'footer')).toEqual(Array(6).fill([PAGE_MARK]))
})

it('the header kind is that of the page of the caret', async () => {
  const { controller: c } = await sections(1)
  act(c, { type: 'evenOddHf', on: true })
  const before = texts(c, 'header')
  act(c, { type: 'pageNumber', kind: 'header', align: 'center' })
  expect(texts(c, 'header')).toEqual(before)
  expect(texts(c, 'header', 'even')[1]).toEqual([PAGE_MARK])
})

it('Edit Header opens the header of the page of the caret', async () => {
  const { controller: c } = await sections(2)
  const strip = c.editor.view.dom.parentElement!.appendChild(document.createElement('div'))
  strip.className = 'page-gap-hf page-hf-header'
  Object.assign(strip.dataset, { hfKind: 'header', hfSection: '2', hfPageIdx: '2' })
  act(c, { type: 'edit', kind: 'header' })
  expect(c.hfEditing).toMatchObject({ kind: 'header', section: 2, pageIdx: 2 })
  act(c, { type: 'close' })
})

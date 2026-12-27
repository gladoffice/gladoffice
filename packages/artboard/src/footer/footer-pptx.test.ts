// SPDX-License-Identifier: Apache-2.0
// Header and Footer through a .pptx (docs/spec/pptx-mapping.md, Header and Footer boxes).
import { exportPptx, importPptx, savePptxOnto } from '@gladoffice/pptx-artboard'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import type { ArtboardDocument, GroupElement, TextElement } from '../types'
import { cloneElements, createDocument, createPage, createText } from '../utils/factory'
import { applyFooter, footerOf, type FooterOptions } from './footer'

const AUTO: FooterOptions = {
  date: { auto: true },
  footer: 'Draft',
  number: true,
  notOnTitle: false,
}
const FIXED: FooterOptions = { ...AUTO, date: { auto: false, text: '24 December' } }

/** four slides, each with its own title and, as in a template, the same drawn footer */
function deck(): ArtboardDocument {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages = ['One', 'Two', 'Three', 'Four'].map((name) => ({
    ...createPage(),
    elements: [
      createText({ text: name, role: 'title', x: 80, y: 80, width: 900 }),
      createText({ text: 'Drawn footer', role: 'footer', x: 80, y: 900, width: 400 }),
    ],
  }))
  return doc
}
const texts = (doc: ArtboardDocument) =>
  doc.pages.map((p) => p.elements.filter((e): e is TextElement => e.type === 'text'))
const count = (doc: ArtboardDocument, text: string) =>
  texts(doc).map((els) => els.filter((e) => e.text === text).length)

async function open(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  const base = { bytes, source, snapshot: structuredClone(doc) }
  return { doc, save: async () => (await savePptxOnto(doc, base)).bytes }
}

it.each([
  ['an updating date', AUTO],
  ['a fixed date', FIXED],
])('Header and Footer finds and changes its boxes in a reopened file: %s', async (_, options) => {
  const made = deck()
  applyFooter(made, made.pages, options)
  const first = await open((await exportPptx(made)).bytes)
  expect(first.doc.pages.map(footerOf)).toEqual(Array(4).fill(options))

  const changed = { ...options, footer: 'Final' }
  applyFooter(first.doc, first.doc.pages, changed)
  const second = await open(await first.save())
  expect(second.doc.pages.map(footerOf)).toEqual(Array(4).fill(changed))
  expect(texts(second.doc).map((els) => els.length)).toEqual([5, 5, 5, 5])

  const off = { date: false, footer: false, number: false, notOnTitle: false } as const
  applyFooter(second.doc, second.doc.pages, off)
  const third = await open(await second.save())
  expect(texts(third.doc).map((els) => els.length)).toEqual([2, 2, 2, 2])
})

it('a footer the template draws stays on every slide beside the Header and Footer boxes', async () => {
  const made = deck()
  applyFooter(made, made.pages, FIXED)
  const { doc, save } = await open((await exportPptx(made)).bytes)
  expect(count(doc, 'Drawn footer')).toEqual([1, 1, 1, 1])
  expect(count(doc, 'Draft')).toEqual([1, 1, 1, 1])
  applyFooter(doc, doc.pages, { ...FIXED, footer: 'Final' })
  const again = await open(await save())
  expect(count(again.doc, 'Drawn footer')).toEqual([1, 1, 1, 1])
})

it("a template's title slide has no footer boxes when they are not on the title slide, before a save and after", async () => {
  const made = deck()
  made.pages[0]!.role = 'title'
  made.pages[1]!.role = 'content'
  // the file names the first slide's layout "Title Slide", though it has no subtitle
  const { doc } = await open((await exportPptx(made)).bytes)
  for (const d of [made, doc]) {
    applyFooter(d, d.pages, FIXED)
    expect(count(d, 'Draft')).toEqual([1, 1, 1, 1])
    applyFooter(d, d.pages, { ...FIXED, notOnTitle: true })
    expect.soft(count(d, 'Draft')).toEqual([0, 1, 1, 1])
  }
})

it("a PowerPoint master's own footer, date and number stay beside the Header and Footer boxes", async () => {
  const zip = unzipSync((await exportPptx(deck())).bytes)
  const path = 'ppt/slideMasters/slideMaster1.xml'
  const placeholder = (type: string, i: number) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${90 + i}" name="${type}"/><p:cNvSpPr/>` +
    `<p:nvPr><p:ph type="${type}" idx="${10 + i}"/></p:nvPr></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${i * 3000000}" y="6000000"/><a:ext cx="2500000" cy="400000"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>' +
    `<a:p><a:r><a:rPr lang="en-US"/><a:t>Master ${type}</a:t></a:r></a:p></p:txBody></p:sp>`
  zip[path] = strToU8(
    strFromU8(zip[path]!)
      .replace('</p:spTree>', `${['dt', 'ftr', 'sldNum'].map(placeholder).join('')}</p:spTree>`)
      .replace('<p:txStyles>', '<p:hf hdr="0" dt="1" ftr="1" sldNum="1"/><p:txStyles>'),
  )
  const { doc, save } = await open(zipSync(zip))
  const expectMasters = (of: ArtboardDocument) => {
    for (const type of ['dt', 'ftr', 'sldNum'])
      expect(count(of, `Master ${type}`), type).toEqual([1, 1, 1, 1])
  }
  expectMasters(doc)
  applyFooter(doc, doc.pages, FIXED)
  const back = (await open(await save())).doc
  expectMasters(back)
  expect(back.pages.map(footerOf)).toEqual(Array(4).fill(FIXED))
})

it.each(['Speaker', 'Header and Footer Text 5 - Speaker'])(
  'a Header and Footer box named %s by the user stays when the dialog changes the footer',
  async (name) => {
    const made = deck()
    applyFooter(made, made.pages, FIXED)
    const page = made.pages[0]!
    const box = page.elements.find((e) => e.type === 'text' && e.footer === 'text') as TextElement
    page.elements.push({ ...box, id: 'speaker', name, text: 'Prof. Lee', y: 500 })
    const { doc, save } = await open((await exportPptx(made)).bytes)
    applyFooter(doc, doc.pages, { ...FIXED, footer: 'Final' })
    const back = (await open(await save())).doc
    expect(texts(back)[0]!.find((e) => e.text === 'Prof. Lee')?.name).toBe(name)
    expect(footerOf(back.pages[0]!).footer).toBe('Final')
  },
)

it('a Header and Footer box in a group is none of the dialog’s, before a save and after', async () => {
  const made = deck()
  applyFooter(made, made.pages, FIXED)
  const page = made.pages[0]!
  const box = page.elements.find((e) => e.type === 'text' && e.footer === 'text') as TextElement
  const { x, y, width, height } = box
  const own = { id: 'g', type: 'group', rotation: 0, opacity: 1 } as const
  const children = [{ ...box, x: 0, y: 0 }]
  const group: GroupElement = { ...own, x, y, width, height, children }
  page.elements = [...page.elements.filter((e) => e !== box), group]
  expect(footerOf(page).footer).toBe(false)
  const { doc } = await open((await exportPptx(made)).bytes)
  expect(footerOf(doc.pages[0]!).footer).toBe(false)
  expect(count(doc, 'Draft')).toEqual([1, 1, 1, 1])
})

it('a copy of a reopened footer stays independent after another save', async () => {
  const made = deck()
  applyFooter(made, made.pages, FIXED)
  const { doc, save } = await open((await exportPptx(made)).bytes)
  const page = doc.pages[0]!
  page.elements.push(
    ...cloneElements(
      page.elements.filter((e) => e.type === 'text' && e.footer),
      16,
    ),
  )
  const reopened = await open(await save())
  applyFooter(reopened.doc, reopened.doc.pages, {
    ...FIXED,
    footer: false,
    number: false,
    date: false,
  })
  expect(count(reopened.doc, 'Draft')).toEqual([1, 0, 0, 0])
  expect(texts(reopened.doc)[0]).toHaveLength(5)
})

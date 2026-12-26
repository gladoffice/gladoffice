// SPDX-License-Identifier: Apache-2.0
// Slide Master view with PowerPoint files (docs/spec/editors.md, Slide Master view).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  propagateMasters,
  type ArtboardDocument,
  type CanvasElement,
  type ImageElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { resizeDocument } from '@gladoffice/artboard/utils/resize'
import { openPptx } from '@gladoffice/pptx-engine'
import { importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const business = () =>
  new Uint8Array(
    readFileSync(resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')),
  )

describe('an edited layout saves into slideLayoutN.xml and untouched slides stay byte-identical', () => {
  it('imports the master and its layouts, and writes a moved placeholder back', async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const masters = doc.masters!
    expect(masters[0]!.kind).toBe('master')
    const layouts = masters.filter((m) => m.kind === 'layout')
    expect(layouts.map((m) => m.layout)).toEqual(doc.layouts!.map((l) => l.id))

    // the layout of the second slide: its title placeholder moves down
    const used = doc.pages[1]!.layout!
    const page = layouts.find((m) => m.layout === used)!
    const title = page.page.elements.find(
      (e) => (e as TextElement).placeholder === 'title',
    ) as TextElement
    expect(title).toBeTruthy()
    const before = structuredClone(masters)
    title.y += 100
    propagateMasters(doc, before)
    const moved = doc.pages
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p.layout === used)
      .map(({ i }) => i)
    expect(moved.length).toBeGreaterThan(0)

    const { bytes } = await savePptxOnto(doc, base)
    const was = unzipSync(original)
    const now = unzipSync(bytes)
    expect(strFromU8(now[used]!)).not.toBe(strFromU8(was[used]!))
    // the slides of other layouts are untouched
    const opened = await openPptx(original)
    opened.deck.slides.forEach((s, i) => {
      if (!moved.includes(i)) expect(strFromU8(now[s.path]!), s.path).toBe(strFromU8(was[s.path]!))
    })
    // and the moved title is where the layout now has it, read back from the file
    const back = await importPptx(bytes)
    const layoutBack = back.doc.masters!.find((m) => m.layout === used)!
    const titleBack = layoutBack.page.elements.find(
      (e) => (e as TextElement).placeholder === 'title',
    )!
    expect(Math.abs(titleBack.y - title.y)).toBeLessThan(1)
  })
})

it('a resized deck saves its master and layouts where its slides have them', async () => {
  // the master draws a logo, as every slide shows it
  const zip = unzipSync(business())
  const path = 'ppt/slideMasters/slideMaster1.xml'
  const logo =
    '<p:sp><p:nvSpPr><p:cNvPr id="97" name="Logo"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr>' +
    '<p:spPr><a:xfrm><a:off x="381000" y="381000"/><a:ext cx="635000" cy="635000"/></a:xfrm>' +
    '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp>'
  zip[path] = strToU8(strFromU8(zip[path]!).replace('</p:spTree>', `${logo}</p:spTree>`))
  const original = zipSync(zip)
  const { doc, source } = await importPptx(original)
  const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
  resizeDocument(doc, doc.width * 2, doc.height, true)
  const { bytes } = await savePptxOnto(doc, base)
  const back = (await importPptx(bytes)).doc
  const places = (d: ArtboardDocument) =>
    [...d.pages, ...d.masters!.map((m) => m.page)].map((p) =>
      p.elements.map((e) => [e.x, e.y, e.width].map(Math.round)),
    )
  expect(places(doc).flat().length).toBeGreaterThan(0)
  expect(places(back)).toEqual(places(doc))
})

describe('a shape hidden in Slide Master view', () => {
  it.each([
    ['alone', '', ''],
    [
      'in a group',
      '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="98" name="Pair"/><p:cNvGrpSpPr/><p:nvPr userDrawn="1"/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/><a:chOff x="0" y="0"/><a:chExt cx="914400" cy="914400"/></a:xfrm></p:grpSpPr>',
      '</p:grpSp>',
    ],
  ])('%s is hidden in the master part, and shown again by a later save', async (_, open, close) => {
    const zip = unzipSync(business())
    const path = 'ppt/slideMasters/slideMaster1.xml'
    zip[path] = strToU8(
      strFromU8(zip[path]!).replace(
        '</p:grpSpPr>',
        `</p:grpSpPr>${open}<p:sp><p:nvSpPr><p:cNvPr id="99" name="Badge"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="E8242B"/></a:solidFill></p:spPr></p:sp>${close}`,
      ),
    )
    const original = zipSync(zip)
    const { doc, source } = await importPptx(original)
    const hide = async (base: PptxBase, hidden: boolean) => {
      const before = structuredClone(doc.masters!)
      const badge = doc
        .masters![0]!.page.elements.flatMap((e) => (e.type === 'group' ? e.children : [e]))
        .find((e) => e.name === 'Badge')!
      badge.hidden = hidden
      propagateMasters(doc, before)
      return savePptxOnto(doc, base)
    }
    const badge = (bytes: Uint8Array) =>
      /<p:cNvPr id="99"[^>]*>/.exec(strFromU8(unzipSync(bytes)[path]!))![0]
    const base = { bytes: original, source, snapshot: structuredClone(doc) }
    const saved = await hide(base, true)
    expect(badge(saved.bytes)).toContain('hidden="1"')
    const again = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
    expect(badge((await hide(again, false)).bytes)).not.toContain('hidden')
  })
})

describe('hidden shapes of a master or layout in the file', () => {
  const MASTER = 'ppt/slideMasters/slideMaster1.xml'
  const shape = (id: number, name: string, attrs = '') =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"${attrs}/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="E8242B"/></a:solidFill></p:spPr></p:sp>`
  const HIDDEN = ' hidden="1"'
  const pair = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="95" name="Pair"/><p:cNvGrpSpPr/><p:nvPr userDrawn="1"/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/><a:chOff x="0" y="0"/><a:chExt cx="914400" cy="914400"/></a:xfrm></p:grpSpPr>${shape(96, 'Seen')}${shape(97, 'Unseen', HIDDEN)}</p:grpSp>`
  async function open() {
    const zip = unzipSync(business())
    const layout = Object.keys(zip).find((p) => /slideLayouts\/slideLayout\d+\.xml$/.test(p))!
    const put = (path: string, xml: string) => {
      zip[path] = strToU8(strFromU8(zip[path]!).replace('</p:grpSpPr>', `</p:grpSpPr>${xml}`))
    }
    put(MASTER, shape(99, 'Badge', HIDDEN) + pair)
    put(layout, shape(98, 'Mark', HIDDEN))
    const bytes = zipSync(zip)
    const { doc, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    return { doc, base, layout }
  }
  const all = (els: CanvasElement[]): CanvasElement[] =>
    els.flatMap((e) => [e, ...(e.type === 'group' ? all(e.children) : [])])
  const named = (els: CanvasElement[], name: string) => all(els).find((e) => e.name === name)
  /** how many of these shapes each slide draws */
  const drawn = (doc: ArtboardDocument) => {
    const count = (els: CanvasElement[]): number =>
      els
        .filter((e) => !e.hidden)
        .reduce(
          (n, e) =>
            n + (e.type === 'group' ? count(e.children) : +('fill' in e && e.fill === '#e8242b')),
          0,
        )
    return [...new Set(doc.pages.map((p) => count(p.elements)))]
  }

  it('are listed in Slide Master view as hidden, and drawn on no slide', async () => {
    const { doc, layout } = await open()
    const master = doc.masters![0]!.page.elements
    expect(named(master, 'Badge')).toMatchObject({ hidden: true })
    expect(named(master, 'Pair')!.hidden).toBeUndefined()
    expect(named(master, 'Seen')!.hidden).toBeUndefined()
    expect(named(master, 'Unseen')).toMatchObject({ hidden: true })
    const mark = doc.masters!.find((m) => m.layout === layout)!.page.elements
    expect(named(mark, 'Mark')).toMatchObject({ hidden: true })
    const before = structuredClone(doc.masters!)
    named(master, 'Pair')!.x += 10
    expect(drawn(doc)).toEqual([1])
    propagateMasters(doc, before)
    expect(drawn(doc)).toEqual([1])
  })

  it('are no boxes of a new slide', async () => {
    const zip = unzipSync(business())
    const path = 'ppt/slideLayouts/slideLayout2.xml'
    const rolesOf = async () => {
      const { doc } = await importPptx(zipSync(zip))
      return doc.layouts!.find((l) => l.id === path)!.placeholders.map((p) => p.role)
    }
    const all = await rolesOf()
    expect(all).toContain('title')
    zip[path] = strToU8(
      strFromU8(zip[path]!).replace(
        /<p:sp>\s*<p:nvSpPr>\s*<p:cNvPr\b(?=(?:(?!<\/p:sp>)[\s\S])*?<p:ph type="title")/,
        (tag) => `${tag} hidden="1"`,
      ),
    )
    expect(await rolesOf()).toEqual(all.filter((role) => role !== 'title'))
  })

  it('are kept byte for byte, and one shown and moved is shown there and on the slides', async () => {
    const { doc, base, layout } = await open()
    const was = unzipSync(base.bytes)
    const text = (zip: ReturnType<typeof unzipSync>, path: string) => strFromU8(zip[path]!)
    doc.pages[0]!.notes = 'Only the notes'
    const untouched = unzipSync((await savePptxOnto(doc, base)).bytes)
    for (const path of [MASTER, layout]) expect(text(untouched, path)).toBe(text(was, path))
    const before = structuredClone(doc.masters!)
    const badge = named(doc.masters![0]!.page.elements, 'Badge')!
    delete badge.hidden
    badge.x += 100
    propagateMasters(doc, before)
    const saved = await savePptxOnto(doc, base)
    const xml = text(unzipSync(saved.bytes), MASTER)
    expect(xml).toContain('name="Badge">')
    expect(xml).not.toContain('gladHidden')
    // the shape in the group stays hidden
    expect(xml).toContain('name="Unseen" hidden="1"')
    const again = (await importPptx(saved.bytes)).doc
    const back = named(again.masters![0]!.page.elements, 'Badge')!
    expect(back.hidden).toBeUndefined()
    expect(Math.abs(back.x - badge.x)).toBeLessThan(1)
    expect(drawn(again)).toEqual([2])
  })
})

describe('the master background', () => {
  it('a new master background goes into slideMaster1.xml and onto the slides that followed it', async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const before = structuredClone(doc.masters!)
    const master = doc.masters!.find((m) => m.kind === 'master')!
    const followers = doc.pages.filter(
      (p) => JSON.stringify(p.background) === JSON.stringify(master.page.background),
    ).length
    master.page.background = '#123456'
    propagateMasters(doc, before)
    expect(doc.pages.filter((p) => p.background === '#123456').length).toBeGreaterThanOrEqual(
      Math.min(1, followers),
    )
    const { bytes } = await savePptxOnto(doc, base)
    const part = strFromU8(unzipSync(bytes)['ppt/slideMasters/slideMaster1.xml']!)
    expect(part).toContain('123456')
  })
})

describe('metafiles on the slide master', () => {
  /** the business deck with an EMF logo on its slide master */
  const withLogo = () => {
    const zip = unzipSync(business())
    zip['ppt/media/logo.emf'] = new Uint8Array([1, 0, 0, 0, 0x6c, 0, 0, 0])
    const rels = 'ppt/slideMasters/_rels/slideMaster1.xml.rels'
    zip[rels] = strToU8(
      strFromU8(zip[rels]!).replace(
        '</Relationships>',
        '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.emf"/></Relationships>',
      ),
    )
    const master = 'ppt/slideMasters/slideMaster1.xml'
    zip[master] = strToU8(
      strFromU8(zip[master]!).replace(
        '</p:grpSpPr>',
        '</p:grpSpPr><p:pic><p:nvPicPr><p:cNvPr id="99" name="Logo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId99"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>',
      ),
    )
    return zipSync(zip)
  }
  const logoOf = (elements: CanvasElement[]) =>
    elements.find((e): e is ImageElement => e.type === 'image' && e.name === 'Logo')

  it('a metafile on the slide master is rasterized for Slide Master view', async () => {
    const asked: string[] = []
    const url = 'data:image/png;base64,iVBORw0KGgo='
    const { doc } = await importPptx(withLogo(), {
      rasterize: async (_bytes, ext) => {
        asked.push(ext)
        return url
      },
    })
    const master = doc.masters!.find((m) => m.kind === 'master')!
    expect(logoOf(master.page.elements)?.src).toBe(url)
    expect(logoOf(doc.pages[0]!.elements)?.src).toBe(url)
    expect(asked.every((ext) => ext === 'emf')).toBe(true)
  })

  it("an unrasterized master metafile is reported against the slides that show it, not the master's", async () => {
    const { doc, report } = await importPptx(withLogo())
    expect(logoOf(doc.masters!.find((m) => m.kind === 'master')!.page.elements)?.src).toBe('')
    doc.pages.forEach((page, slide) => {
      const shown = page.elements.filter((e) => e.type === 'image' && !e.src).length
      const item = report.items.find((i) => i.code === 'picture.metafile' && i.slide === slide)
      expect(item?.count ?? 0, `slide ${slide}`).toBe(shown)
    })
  })
})

// docs/spec/pptx-mapping.md, Import: keeping content on another template skips them
describe('Header and Footer placeholders', () => {
  it('a slide’s date, footer and slide number boxes import as Header and Footer boxes', async () => {
    const bytes = readFileSync(resolve(repo, 'fixtures/slides/01-masters-layouts.pptx'))
    const { doc } = await importPptx(new Uint8Array(bytes))
    const boxes = doc.pages[1]!.elements.filter((e): e is TextElement => e.type === 'text')
    expect(boxes.filter((e) => e.footer).map((e) => [e.footer, e.text])).toEqual([
      ['date', '3 November 2026'],
      ['text', 'Harbour Logistics · Quarterly review'],
      ['number', '‹#›'],
    ])
    expect(boxes.find((e) => e.placeholder === 'body')!.footer).toBeUndefined()
  })
})

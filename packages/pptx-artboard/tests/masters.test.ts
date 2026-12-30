// SPDX-License-Identifier: Apache-2.0
// Slide Master view with PowerPoint files (docs/spec/editors.md, Slide Master view).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  propagateMasters,
  styleRange,
  resolveStyle,
  type ArtboardDocument,
  type CanvasElement,
  type ImageElement,
  type Page,
  type TextElement,
} from '@gladoffice/artboard/model'
import { applyDesignOps, applyDesignOpsInPlace } from '@gladoffice/artboard/agent/design-ops'
import { resizeDocument } from '@gladoffice/artboard/utils/resize'
import { openPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const business = () =>
  new Uint8Array(
    readFileSync(resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')),
  )

describe('an edited layout saves into slideLayoutN.xml and untouched slides stay byte-identical', () => {
  it('Change Layout respects paragraph and box overrides and a size picked in the editor', async () => {
    const zip = unzipSync(business())
    const edit = (path: string, fn: (xml: string) => string) => {
      zip[path] = strToU8(fn(strFromU8(zip[path]!)))
    }
    edit('ppt/slides/slide2.xml', (xml) =>
      xml.replace(
        '<a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Financial results',
        '<a:bodyPr><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="r"><a:spcBef><a:spcPts val="900"/></a:spcBef><a:buNone/></a:pPr><a:r><a:t>Financial results',
      ),
    )
    edit('ppt/slideLayouts/slideLayout4.xml', (xml) =>
      xml.replace(
        '<a:lvl1pPr><a:defRPr sz="2800"/>',
        '<a:lvl1pPr algn="ctr"><a:defRPr sz="2800" b="1"><a:solidFill><a:srgbClr val="123456"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr>',
      ),
    )
    const original = zipSync(zip)
    const { doc, source } = await importPptx(original)
    const base = { bytes: original, source, snapshot: structuredClone(doc) }
    const body = (page: Page) =>
      page.elements.find((e): e is TextElement => e.type === 'text' && e.placeholder === 'body')!
    const el = body(doc.pages[1]!)
    styleRange(el, 0, 9, { fontSize: 68 })
    applyDesignOpsInPlace(doc, [{ op: 'setSlideLayout', page: 1, layout: 'Two Content' }])
    const check = (box: TextElement) => {
      expect(box.autofit).toBeUndefined()
      const [a, b] = box.paragraphs!
      expect(a!.align ?? box.align).toBe('right')
      expect(a!.spaceBefore).toBe(18)
      expect(a!.marker?.text ?? '').toBe('')
      expect(b!.align ?? box.align).toBe('center')
      expect(resolveStyle(box, a!.runs[0]!)).toMatchObject({
        fontSize: 68,
        fontWeight: 700,
        fontFamily: 'Arial',
        color: '#123456',
      })
      expect(resolveStyle(box, a!.runs[1]!).fontSize).toBe(56)
    }
    check(el)
    const { bytes } = await savePptxOnto(doc, base)
    check(body((await importPptx(bytes)).doc.pages[1]!))
  })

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

describe('masters and layouts of a resized deck', () => {
  /** the fixture with a logo its master draws, and a second master whose layout slide 2 is on */
  function twoMasters() {
    const zip = unzipSync(business())
    const edit = (path: string, change: (xml: string) => string, to = path) =>
      (zip[to] = strToU8(change(strFromU8(zip[path]!))))
    const logo =
      '<p:sp><p:nvSpPr><p:cNvPr id="97" name="Logo"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="381000" y="381000"/><a:ext cx="635000" cy="635000"/></a:xfrm>' +
      '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp>'
    edit('ppt/slideMasters/slideMaster1.xml', (xml) =>
      xml.replace('</p:spTree>', `${logo}</p:spTree>`),
    )
    const second = (text: string) =>
      text
        .replace(/slideMaster1\.xml/g, 'slideMaster2.xml')
        .replace(/slideLayout(\d+)\.xml/g, 'slideLayout2$1.xml')
        .replace(/(<p:sldLayoutId id="21474)8/g, '$19')
    for (const path of Object.keys(zip))
      if (/^ppt\/slide(Masters|Layouts)\//.test(path)) edit(path, second, second(path))
    edit('ppt/slides/_rels/slide2.xml.rels', second)
    edit('ppt/presentation.xml', (xml) =>
      xml.replace(
        '</p:sldMasterIdLst>',
        '<p:sldMasterId id="2147493000" r:id="rId99"/></p:sldMasterIdLst>',
      ),
    )
    edit('ppt/_rels/presentation.xml.rels', (xml) =>
      xml.replace(
        '</Relationships>',
        '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster2.xml"/></Relationships>',
      ),
    )
    edit('[Content_Types].xml', (xml) =>
      xml.replace(/<Override [^>]*slide(?:Master|Layout)\d+\.xml"[^>]*>/g, (m) => m + second(m)),
    )
    return zipSync(zip)
  }
  async function open(bytes: Uint8Array) {
    const { doc, source } = await importPptx(bytes)
    return { doc, base: { bytes, source, snapshot: structuredClone(doc) } satisfies PptxBase }
  }
  const at = (page: Page) => page.elements.map((e) => [e.x, e.y, e.width].map(Math.round))
  const places = (d: ArtboardDocument) => ({
    slides: d.pages.map(at),
    masters: d.masters!.map((m) => [m.name, at(m.page)]),
  })
  const resized = (doc: ArtboardDocument) => resizeDocument(doc, doc.width * 2, doc.height, true)
  const LAYOUTS = /^ppt\/slide(Masters|Layouts)\/[^/]+\.xml$/

  it('a resized deck saves its master and layouts where its slides have them', async () => {
    const original = twoMasters()
    const { doc, base } = await open(original)
    expect(doc.pages[1]!.layout).toBe('ppt/slideLayouts/slideLayout22.xml')
    resized(doc)
    const { bytes } = await savePptxOnto(doc, base)
    expect(places((await open(bytes)).doc)).toEqual(places(doc))
    // the second master's parts too
    expect(doc.masters!.filter((m) => m.kind === 'master')).toHaveLength(2)
    const [was, now] = [unzipSync(original), unzipSync(bytes)]
    for (const path of ['slideMasters/slideMaster2.xml', 'slideLayouts/slideLayout22.xml'])
      expect(strFromU8(now[`ppt/${path}`]!), path).not.toBe(strFromU8(was[`ppt/${path}`]!))
  })

  it('an edit of the second master reaches its part and its slides alone, and a fresh export draws it on them', async () => {
    const { doc, base } = await open(twoMasters())
    const second = doc.masters!.filter((m) => m.kind === 'master')[1]!
    const before = structuredClone(doc.masters!)
    const logoOf = (els: CanvasElement[]) => els.find((e) => e.type === 'shape' && e.width === 100)
    logoOf(second.page.elements)!.x += 300
    second.page.background = '#00ff00'
    propagateMasters(doc, before)
    expect(doc.pages.map((p) => p.background === '#00ff00')).toEqual(
      doc.pages.map((_, i) => i === 1),
    )
    const logos = (d: ArtboardDocument) =>
      d.pages.map((p) => Math.round(logoOf(p.elements)?.x ?? -1))
    expect(new Set(logos(doc)).size).toBe(2)
    const saved = await open((await savePptxOnto(doc, base)).bytes)
    expect(places(saved.doc)).toEqual(places(doc))
    expect(logos(saved.doc)).toEqual(logos(doc))
    const fresh = await open((await exportPptx(doc)).bytes)
    expect(logos(fresh.doc)).toEqual(logos(doc))
    expect(fresh.doc.pages[1]!.background).toBe('#00ff00')
  })

  it('a layout added in the session is exported in its place, and one the file has not got is added to it', async () => {
    const deck = createDocument({ width: 1440, height: 1080 })
    deck.kind = 'deck'
    const done = applyDesignOps(deck, [
      { op: 'addLayout', name: 'Quote', placeholders: ['title', 'body'] },
      { op: 'setSlideLayout', page: 0, layout: 'Quote' },
    ])
    if ('failure' in done) throw new Error(done.failure.error)
    resizeDocument(done.doc, 1920, 1080, true)
    const quote = (d: ArtboardDocument) => at(d.masters!.find((m) => m.name === 'Quote')!.page)
    expect(quote(done.doc).length).toBe(2)
    const exported = (await open((await exportPptx(done.doc)).bytes)).doc
    expect(quote(exported)).toEqual(quote(done.doc))

    const { doc, base } = await open(business())
    resized(doc)
    doc.masters!.push(structuredClone(done.doc.masters!.find((m) => m.name === 'Quote')!))
    const want = places(doc)
    expect(places((await open((await savePptxOnto(doc, base)).bytes)).doc)).toEqual(want)
  })

  it('a layout copied or added in the session is listed in its own master', async () => {
    const { doc, base } = await open(twoMasters())
    const done = applyDesignOps(doc, [
      { op: 'addLayout', name: 'Copied', copy: 'ppt/slideLayouts/slideLayout22.xml' },
      { op: 'addLayout', name: 'Added', placeholders: ['title'] },
    ])
    if ('failure' in done) throw new Error(done.failure.error)
    const { bytes } = await savePptxOnto(done.doc, base)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const zip = unzipSync(bytes)
    const layoutsOf = (n: number) =>
      strFromU8(zip[`ppt/slideMasters/_rels/slideMaster${n}.xml.rels`]!)
    const masterAndLists = (name: string) => {
      const path = Object.keys(zip).find(
        (p) => LAYOUTS.test(p) && strFromU8(zip[p]!).includes(`<p:cSld name="${name}"`),
      )!
      const file = path.split('/').pop()!
      const rels = strFromU8(zip[`ppt/slideLayouts/_rels/${file}.rels`]!)
      return [
        /slideMaster(\d)\.xml/.exec(rels)![1],
        [1, 2].filter((n) => layoutsOf(n).includes(`/${file}"`)),
      ]
    }
    expect(masterAndLists('Copied')).toEqual(['2', [2]])
    expect(masterAndLists('Added')).toEqual(['1', [1]])
  })

  it('an unedited deck keeps its slides, masters and layouts byte for byte', async () => {
    const original = twoMasters()
    const { doc, base } = await open(original)
    const [was, now] = [unzipSync(original), unzipSync((await savePptxOnto(doc, base)).bytes)]
    const parts = Object.keys(was).filter((p) => LAYOUTS.test(p) || /^ppt\/slides\/[^/]+$/.test(p))
    expect(parts.length).toBe(2 + 22 + 5)
    for (const path of parts) expect(strFromU8(now[path]!), path).toBe(strFromU8(was[path]!))
  })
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

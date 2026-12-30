// SPDX-License-Identifier: Apache-2.0
// The agent's master ops on export (docs/spec/agent-editors.md, Slide masters and layouts;
// docs/spec/pptx-mapping.md, Slide master and layouts on export).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  createText,
  type ArtboardDocument,
} from '@gladoffice/artboard/model'
import { applyDesignOps } from '@gladoffice/artboard/agent/design-ops'
import { clonePageWithNewIds } from '@gladoffice/artboard/utils/resize'
import { listSlideLayouts, openPptx } from '@gladoffice/pptx-engine'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'
import {
  newProblems,
  validatePptx,
  xmllintAvailable,
} from '../../../tools/ooxml-validate/validate-pptx.mjs'

const business = () =>
  new Uint8Array(
    readFileSync(
      resolve(import.meta.dirname, '../../pptx-engine/tests/fixtures/01_standard_business.pptx'),
    ),
  )
/** a deck whose master and layouts draw shapes on their slides */
const drawn = () =>
  new Uint8Array(
    readFileSync(resolve(import.meta.dirname, '../../../fixtures/slides/01-masters-layouts.pptx')),
  )
const run = (doc: ArtboardDocument, ops: unknown[]) => {
  const out = applyDesignOps(doc, ops)
  if ('failure' in out) throw new Error(`${out.failure.op}: ${out.failure.error}`)
  return out.doc
}

/** three slides with a title and a body each, on no layout: their masters are derived */
function deck(): ArtboardDocument {
  const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages = [0, 1, 2].map((i) => ({
    ...createPage('#ffffff'),
    elements: [
      Object.assign(
        createText({ text: `Title ${i}`, x: 120, y: 80, width: 1680, height: 140, fontSize: 64 }),
        { role: 'title' as const },
      ),
      Object.assign(
        createText({ text: `Body ${i}`, x: 120, y: 300, width: 1680, height: 600, fontSize: 32 }),
        { role: 'body' as const },
      ),
    ],
  }))
  return doc
}

describe('master ops on export', () => {
  it('a master edited by the agent exports as real master and layout parts, not copies on each slide', async () => {
    const out = applyDesignOps(deck(), [
      {
        op: 'editMasters',
        ops: [
          {
            op: 'addElement',
            page: 0,
            element: {
              type: 'shape',
              id: 'logo',
              x: 1760,
              y: 40,
              width: 120,
              height: 120,
              fill: '#e4572e',
            },
          },
        ],
      },
      { op: 'addLayout', name: 'Quote', placeholders: ['title', 'body'] },
      { op: 'setSlideLayout', page: 2, layout: 'Quote' },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    const doc = out.doc
    // every slide carries the logo as its master copy, as the user's master edit gives it
    for (const page of doc.pages)
      expect(page.elements.some((e) => e.master && e.x === 1760)).toBe(true)

    const { bytes } = await exportPptx(doc)
    const opened = await openPptx(bytes)
    const master = opened.archive.readText('ppt/slideMasters/slideMaster1.xml') ?? ''
    expect(master.toUpperCase()).toContain('E4572E')
    const layouts = listSlideLayouts(opened.archive)
    expect(layouts.map((l) => l.name)).toContain('Quote')
    const quote = layouts.find((l) => l.name === 'Quote')!
    expect(quote.placeholders.map((p) => p.type)).toEqual(expect.arrayContaining(['title', 'body']))
    expect(opened.deck.slides[2]!.layoutPath).toBe(quote.path)
    for (const slide of opened.deck.slides) {
      const xml = opened.archive.readText(slide.path) ?? ''
      // the logo is the master's: no slide writes a copy or hides the master's shapes
      expect(xml.toUpperCase()).not.toContain('E4572E')
      expect(xml).not.toContain('showMasterSp="0"')
    }
  })

  it('placeholder text and theme fonts with $ signs export as typed', async () => {
    const doc = run(deck(), [
      { op: 'addLayout', name: 'Quote', placeholders: ['title', 'body'] },
      { op: 'setSlideLayout', page: 2, layout: 'Quote' },
    ])
    const text = "Revenue (US$'000) $$5"
    for (const m of doc.masters!)
      for (const el of m.page.elements) if (el.type === 'text' && el.placeholder) el.text = text
    const { theme: imported } = (await importPptx(business())).doc
    doc.theme = { ...imported!, fonts: { major: "Cost $'x", minor: "Cost $'x" } }
    const opened = await openPptx((await exportPptx(doc)).bytes)
    const quote = listSlideLayouts(opened.archive).find((l) => l.name === 'Quote')!
    for (const path of [quote.path, 'ppt/slideMasters/slideMaster1.xml'])
      expect(opened.archive.readText(path)).toContain(`<a:t>${text}</a:t>`)
    const theme = opened.archive.readText('ppt/theme/theme1.xml')!
    expect(theme.match(/<a:latin typeface="Cost \$'x"\/>/g)).toHaveLength(2)
  })

  it('an opened PowerPoint file keeps layout renames and master edits over two saves', async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const layouts = doc.masters!.filter((m) => m.kind === 'layout')
    // a rename is written into the layout's part, a name with `$&` as it is
    const renamed = run(doc, [
      { op: 'renameLayout', layout: layouts[1]!.layout!, name: 'Price $& list' },
    ])
    const first = await savePptxOnto(renamed, base)
    const named = await importPptx(first.bytes)
    expect(named.doc.masters!.map((m) => m.name)).toContain('Price $& list')
    expect(named.doc.masters!.filter((m) => m.kind === 'layout')).toHaveLength(layouts.length)

    // a second save onto the first: the next rename and a master shape are kept too
    const next: PptxBase = { bytes: first.bytes, source: first.source, snapshot: renamed }
    const edited = run(renamed, [
      { op: 'renameLayout', layout: layouts[2]!.layout!, name: 'Second' },
      {
        op: 'editMasters',
        ops: [
          {
            op: 'addElement',
            page: 0,
            element: {
              type: 'shape',
              id: 'mark',
              x: 5,
              y: 5,
              width: 40,
              height: 40,
              fill: '#a1b2c3',
            },
          },
        ],
      },
    ])
    const second = await savePptxOnto(edited, next)
    const back = await importPptx(second.bytes)
    const names = back.doc.masters!.filter((m) => m.kind === 'layout').map((m) => m.name)
    expect(names).toHaveLength(layouts.length)
    expect(names).toEqual(expect.arrayContaining(['Price $& list', 'Second']))
    const opened = await openPptx(second.bytes)
    const master = opened.archive.readText('ppt/slideMasters/slideMaster1.xml')!
    expect(master.toUpperCase()).toContain('A1B2C3')
    for (const page of back.doc.pages)
      expect(page.elements.filter((e) => e.type === 'shape' && e.fill === '#a1b2c3')).toMatchObject(
        [{ master: true }],
      )
    expect(back.doc.pages).toHaveLength(doc.pages.length)
  })

  it('an opened PowerPoint file writes an added layout as a new part and removes a deleted one, save after save', async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const layouts = doc.masters!.filter((m) => m.kind === 'layout')
    const unused = layouts.find((l) => !doc.pages.some((p) => p.layout === l.layout))!
    const bar = { type: 'shape', id: 'bar', x: 0, y: 0, width: 100, height: 20, fill: '#123456' }
    const edited = run(doc, [
      { op: 'addLayout', name: 'Quote', placeholders: ['title', 'body'] },
      // a shape of the new layout's own (the layout pages follow the master, page 0)
      { op: 'editMasters', ops: [{ op: 'addElement', page: layouts.length + 1, element: bar }] },
      { op: 'setSlideLayout', page: 0, layout: 'Quote' },
      { op: 'addPage' },
      { op: 'setSlideLayout', page: doc.pages.length, layout: 'Quote' },
      { op: 'removeLayout', layout: unused.layout },
    ])
    const first = await savePptxOnto(edited, base)
    const opened = await openPptx(first.bytes)
    const parts = listSlideLayouts(opened.archive)
    expect(parts).toHaveLength(layouts.length)
    const quote = parts.find((l) => l.name === 'Quote')!
    expect(quote.placeholders.map((p) => p.type)).toEqual(expect.arrayContaining(['title', 'body']))
    expect(opened.deck.slides[0]!.layoutPath).toBe(quote.path)
    // the new slide on it shows the layout's shape, with no copy of its own
    const added = opened.deck.slides[doc.pages.length]!
    expect(added.layoutPath).toBe(quote.path)
    expect(opened.archive.readText(quote.path)!.toUpperCase()).toContain('123456')
    expect(opened.archive.readText(added.path)!.toUpperCase()).not.toContain('123456')
    // and so does the slide moved onto it (review r1)
    expect(opened.archive.readText(opened.deck.slides[0]!.path)!.toUpperCase()).not.toContain(
      '123456',
    )
    // the written parts pass the OOXML schemas as the original did
    if (xmllintAvailable())
      expect(newProblems(await validatePptx(original), await validatePptx(first.bytes))).toEqual([])
    expect(parts.map((p) => p.path)).not.toContain(unused.layout)
    const files = unzipSync(first.bytes)
    const types = strFromU8(files['[Content_Types].xml']!)
    expect(types).toContain(`"/${quote.path}"`)
    expect(types).not.toContain(`"/${unused.layout}"`)
    expect(Object.keys(files)).not.toContain(unused.layout)
    // the master lists the new layout, by id and relationship, and no longer the deleted one
    const master = strFromU8(files['ppt/slideMasters/slideMaster1.xml']!)
    const masterRels = strFromU8(files['ppt/slideMasters/_rels/slideMaster1.xml.rels']!)
    const file = (path: string) => path.slice(path.lastIndexOf('/') + 1)
    expect(masterRels).toContain(file(quote.path))
    expect(masterRels).not.toContain(`/${file(unused.layout!)}"`)
    expect(master.match(/<p:sldLayoutId\b/g)).toHaveLength(layouts.length)
    const back = await importPptx(first.bytes)
    expect(back.doc.masters!.filter((m) => m.kind === 'layout').map((m) => m.name)).toContain(
      'Quote',
    )
    expect(back.doc.pages[0]!.layout).toBe(quote.path)

    // a second save onto the first: the new layout is that file's part now, renamed in place
    const next: PptxBase = { bytes: first.bytes, source: first.source, snapshot: edited }
    const renamed = run(edited, [{ op: 'renameLayout', layout: 'Quote', name: 'Pull quote' }])
    const second = await savePptxOnto(renamed, next)
    const again = await openPptx(second.bytes)
    const names = listSlideLayouts(again.archive).map((l) => l.name)
    expect(names).toHaveLength(layouts.length)
    expect(names).toContain('Pull quote')
    expect(names).not.toContain('Quote')
    expect(again.deck.slides[0]!.layoutPath).toBe(quote.path)
  })

  it('a layout removed and added again between two saves is a new part, never the old one', async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    const count = doc.masters!.filter((m) => m.kind === 'layout').length
    const first = run(doc, [{ op: 'addLayout', name: 'First' }])
    const one = await savePptxOnto(first, {
      bytes: original,
      source,
      snapshot: structuredClone(doc),
    })
    const firstPath = listSlideLayouts((await openPptx(one.bytes)).archive).find(
      (l) => l.name === 'First',
    )!.path
    // the same layout id (custom-1) again, with another name and placeholders
    const again = run(first, [
      { op: 'removeLayout', layout: 'First' },
      { op: 'addLayout', name: 'Second', placeholders: ['title', 'subtitle'] },
    ])
    expect(again.masters!.find((m) => m.name === 'Second')!.layout).toBe('custom-1')
    const two = await savePptxOnto(again, { bytes: one.bytes, source: one.source, snapshot: first })
    const layouts = listSlideLayouts((await openPptx(two.bytes)).archive)
    expect(layouts).toHaveLength(count + 1)
    expect(layouts.map((l) => l.name)).not.toContain('First')
    const second = layouts.find((l) => l.name === 'Second')!
    expect(second.placeholders.map((p) => p.type)).toContain('subTitle')
    expect(unzipSync(two.bytes)[firstPath] === undefined || second.path === firstPath).toBe(true)
  })

  it('a deleted layout is not kept for a new page that followed a slide on it (review r1)', async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    const gone = doc.pages[0]!.layout!
    // every slide deleted, one blank page on no layout, and the first slide's layout removed
    const blank = { ...doc, pages: [createPage('#ffffff')] }
    const edited = run(blank, [{ op: 'removeLayout', layout: gone }])
    const { bytes } = await savePptxOnto(edited, {
      bytes: original,
      source,
      snapshot: structuredClone(doc),
    })
    const opened = await openPptx(bytes)
    expect(listSlideLayouts(opened.archive).map((l) => l.path)).not.toContain(gone)
    expect(opened.deck.slides).toHaveLength(1)
    expect(opened.deck.slides[0]!.layoutPath).not.toBe(gone)
  })

  it("an added layout's placeholder keeps the font, colour and size it differs from the master by", async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    const masterTitle = doc.masters![0]!.page.elements.find(
      (e) => e.type === 'text' && e.placeholder === 'title',
    )!
    const added = run(doc, [{ op: 'addLayout', name: 'Loud', placeholders: ['title'] }])
    const page = added.masters!.find((m) => m.name === 'Loud')!.page
    const title = page.elements.find((e) => e.type === 'text' && e.placeholder === 'title')!
    const edited = run(added, [
      {
        op: 'editMasters',
        ops: [
          {
            op: 'updateElement',
            id: title.id,
            set: {
              fontFamily: 'Georgia',
              color: '#c0392b',
              fontSize: 77,
              text: 'Find $& in a replacement',
            },
          },
        ],
      },
    ])
    expect(masterTitle.type === 'text' && masterTitle.fontFamily).not.toBe('Georgia')
    const { bytes } = await savePptxOnto(edited, {
      bytes: original,
      source,
      snapshot: structuredClone(doc),
    })
    const opened = await openPptx(bytes)
    const loud = listSlideLayouts(opened.archive).find((l) => l.name === 'Loud')!
    const xml = opened.archive.readText(loud.path)!
    const lst = /<a:lstStyle>[\s\S]*?<\/a:lstStyle>/.exec(xml)?.[0] ?? ''
    expect(lst).toContain('typeface="Georgia"')
    expect(lst.toUpperCase()).toContain('C0392B')
    expect(lst).toContain('sz="3850"') // 77 px = 38.5 pt (units.ts, ptFromPx)
    // the prompt as written, `$&` and all (review r1)
    expect(xml).toContain('Find $&amp; in a replacement')
    if (xmllintAvailable())
      expect(newProblems(await validatePptx(original), await validatePptx(bytes))).toEqual([])
  })

  it("an added layout's placeholder is styled against the master as the file has it (review r2)", async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    const master = doc.masters![0]!
    const title = master.page.elements.find((e) => e.type === 'text' && e.placeholder === 'title')!
    // the master's title edited in memory (its part keeps its text styles), then a layout
    // that copies it
    const edited = run(doc, [
      {
        op: 'editMasters',
        ops: [{ op: 'updateElement', id: title.id, set: { fontFamily: 'Georgia' } }],
      },
      { op: 'addLayout', name: 'Plain', placeholders: ['title'] },
    ])
    const { bytes } = await savePptxOnto(edited, {
      bytes: original,
      source,
      snapshot: structuredClone(doc),
    })
    const opened = await openPptx(bytes)
    const plain = listSlideLayouts(opened.archive).find((l) => l.name === 'Plain')!
    expect(opened.archive.readText(plain.path)).toContain('typeface="Georgia"')
  })

  it('a slide moved between custom layouts sharing an id across saves goes on the new one (review r2)', async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    const builtin = doc.pages[0]!.layout!
    const first = run(doc, [
      { op: 'addLayout', name: 'First' },
      { op: 'setSlideLayout', page: 0, layout: 'First' },
    ])
    const one = await savePptxOnto(first, {
      bytes: original,
      source,
      snapshot: structuredClone(doc),
    })
    const firstPath = listSlideLayouts((await openPptx(one.bytes)).archive).find(
      (l) => l.name === 'First',
    )!.path
    const second = run(first, [
      { op: 'setSlideLayout', page: 0, layout: builtin },
      { op: 'removeLayout', layout: 'First' },
      { op: 'addLayout', name: 'Second' },
      { op: 'setSlideLayout', page: 0, layout: 'Second' },
    ])
    const two = await savePptxOnto(second, {
      bytes: one.bytes,
      source: one.source,
      snapshot: first,
    })
    const opened = await openPptx(two.bytes)
    const layouts = listSlideLayouts(opened.archive)
    const secondPath = layouts.find((l) => l.name === 'Second')!.path
    expect(opened.deck.slides[0]!.layoutPath).toBe(secondPath)
    expect(layouts.map((l) => l.name)).not.toContain('First')
    expect(secondPath === firstPath || !layouts.some((l) => l.path === firstPath)).toBe(true)
  })

  it("a slide with the master's shapes moved onto a new layout still shows the layout's (review r2)", async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    // a master shape on every slide, saved, then a new layout with a bar of its own
    const logo = { type: 'shape', id: 'logo', x: 10, y: 10, width: 40, height: 40, fill: '#a1b2c3' }
    const withLogo = run(doc, [
      { op: 'editMasters', ops: [{ op: 'addElement', page: 0, element: logo }] },
    ])
    const one = await savePptxOnto(withLogo, {
      bytes: original,
      source,
      snapshot: structuredClone(doc),
    })
    const count = withLogo.masters!.length
    const bar = { type: 'shape', id: 'bar', x: 0, y: 0, width: 100, height: 20, fill: '#123456' }
    const moved = run(withLogo, [
      { op: 'addLayout', name: 'Barred' },
      { op: 'editMasters', ops: [{ op: 'addElement', page: count, element: bar }] },
      { op: 'setSlideLayout', page: 0, layout: 'Barred' },
    ])
    const two = await savePptxOnto(moved, {
      bytes: one.bytes,
      source: one.source,
      snapshot: withLogo,
    })
    const opened = await openPptx(two.bytes)
    const slide = opened.archive.readText(opened.deck.slides[0]!.path)!.toUpperCase()
    const layout = opened.archive.readText(opened.deck.slides[0]!.layoutPath!)!.toUpperCase()
    // the bar shows: from the layout, or as the slide's own when the slide hides the layout's
    expect(slide.includes('SHOWMASTERSP="0"') ? slide : layout + slide).toContain('123456')
    if (slide.includes('SHOWMASTERSP="0"')) expect(slide).toContain('A1B2C3')
  })

  it('a slide duplicated as another moves onto an added layout keeps what only its file has', async () => {
    const files = unzipSync(business())
    const path = 'ppt/slides/slide2.xml'
    // something Slides does not model, which only a copy of the slide keeps
    files[path] = strToU8(
      strFromU8(files[path]!).replace(
        '</p:spTree>',
        '<p:extLst><p:ext uri="{GLAD-KEPT}"/></p:extLst></p:spTree>',
      ),
    )
    const original = zipSync(files)
    const { doc, source } = await importPptx(original)
    const copy = clonePageWithNewIds(structuredClone(doc.pages[1]!))
    const pages = [...doc.pages.slice(0, 2), copy, ...doc.pages.slice(2)]
    const edited = run({ ...doc, pages }, [
      { op: 'addLayout', name: 'Quote', placeholders: ['title'] },
      { op: 'setSlideLayout', page: 1, layout: 'Quote' },
    ])
    const { bytes } = await savePptxOnto(edited, {
      bytes: original,
      source,
      snapshot: structuredClone(doc),
    })
    const opened = await openPptx(bytes)
    const quote = listSlideLayouts(opened.archive).find((l) => l.name === 'Quote')!
    expect(opened.deck.slides.slice(1, 3).map((s) => s.layoutPath)).toEqual([
      quote.path,
      doc.pages[1]!.layout,
    ])
    expect(opened.archive.readText(opened.deck.slides[2]!.path)).toContain('GLAD-KEPT')
  })

  it("a copied layout has the frame its original's title takes from the master", async () => {
    const files = unzipSync(business())
    const path = 'ppt/slideLayouts/slideLayout2.xml'
    const xml = strFromU8(files[path]!)
    const title = [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].find((m) =>
      /<p:ph\b[^>]*type="title"/.test(m[0]),
    )![0]
    files[path] = strToU8(
      xml.replace(title, () => title.replace(/<p:spPr>[\s\S]*?<\/p:spPr>/, '<p:spPr/>')),
    )
    const original = zipSync(files)
    const { doc, source } = await importPptx(original)
    const edited = run(doc, [{ op: 'addLayout', name: 'Copy', copy: path }])
    const { bytes } = await savePptxOnto(edited, {
      bytes: original,
      source,
      snapshot: structuredClone(doc),
    })
    const layouts = listSlideLayouts((await openPptx(bytes)).archive)
    const frame = (name: (l: (typeof layouts)[number]) => boolean) => {
      const { x, y, cx, cy } = layouts.find(name)!.placeholders.find((p) => p.type === 'title')!
      return [x, y, cx, cy].map((v) => Math.round(v / 10_000))
    }
    expect(frame((l) => l.name === 'Copy')).toEqual(frame((l) => l.path === path))
  })

  it('Change Layout, saved and undone, keeps the master shapes over the next save', async () => {
    const original = drawn()
    const { doc, source } = await importPptx(original)
    const shapes = async (bytes: Uint8Array) =>
      (await importPptx(bytes)).doc.pages[0]!.elements.filter(
        (e) => e.type === 'shape' && !e.hidden,
      ).length
    const count = await shapes(original)
    expect(count).toBeGreaterThan(0)
    const home = doc.pages[0]!.layout!
    const moved = run(doc, [
      { op: 'addLayout', name: 'Mine', copy: home },
      { op: 'setSlideLayout', page: 0, layout: 'Mine' },
    ])
    const one = await savePptxOnto(moved, { bytes: original, source, snapshot: doc })
    const next: PptxBase = { bytes: one.bytes, source: one.source, snapshot: moved }
    expect(await shapes(one.bytes)).toBe(count)
    expect(await shapes((await savePptxOnto(doc, next)).bytes)).toBe(count)
    const back = run(moved, [{ op: 'setSlideLayout', page: 0, layout: home }])
    expect(await shapes((await savePptxOnto(back, next)).bytes)).toBe(count)
  })

  it('a slide whose file hides the master shapes is saved with those the deck shows after Change Layout, and none after its undo', async () => {
    const files = unzipSync(drawn())
    const path = 'ppt/slides/slide1.xml'
    files[path] = strToU8(strFromU8(files[path]!).replace(/<p:sld\b/, '<p:sld showMasterSp="0"'))
    const original = zipSync(files)
    const { doc, source } = await importPptx(original)
    const shapes = async (bytes: Uint8Array) =>
      (await importPptx(bytes)).doc.pages[0]!.elements.filter(
        (e) => e.type === 'shape' && !e.hidden,
      ).length
    const seen = doc.pages[0]!.elements.filter((e) => e.type === 'shape' && !e.hidden).length
    const moved = run(doc, [
      { op: 'addLayout', name: 'Mine', copy: doc.pages[0]!.layout },
      { op: 'setSlideLayout', page: 0, layout: 'Mine' },
    ])
    const want = moved.pages[0]!.elements.filter((e) => e.type === 'shape' && !e.hidden).length
    const one = await savePptxOnto(moved, { bytes: original, source, snapshot: doc })
    expect(await shapes(one.bytes)).toBe(want)
    const two = await savePptxOnto(doc, { bytes: one.bytes, source: one.source, snapshot: moved })
    expect(await shapes(two.bytes)).toBe(seen)
  })

  it('master shapes hidden in the deck stay hidden over Change Layout and its undo', async () => {
    const original = drawn()
    const { doc, source } = await importPptx(original)
    const hidden = structuredClone(doc)
    for (const el of hidden.pages[0]!.elements) if (el.master) el.hidden = true
    const one = await savePptxOnto(hidden, { bytes: original, source, snapshot: doc })
    const moved = run(hidden, [
      { op: 'addLayout', name: 'Mine', copy: doc.pages[0]!.layout },
      { op: 'setSlideLayout', page: 0, layout: 'Mine' },
    ])
    const two = await savePptxOnto(moved, {
      bytes: one.bytes,
      source: one.source,
      snapshot: hidden,
    })
    const three = await savePptxOnto(hidden, {
      bytes: two.bytes,
      source: two.source,
      snapshot: moved,
    })
    for (const { bytes } of [one, two, three]) {
      const [page] = (await importPptx(bytes)).doc.pages
      expect(page!.elements.filter((e) => e.type === 'shape' && !e.hidden)).toEqual([])
    }
  })

  /** a layout part's placeholders, as written */
  const placeholdersOf = async (bytes: Uint8Array, name: string) => {
    const { archive } = await openPptx(bytes)
    const xml = archive.readText(listSlideLayouts(archive).find((l) => l.name === name)!.path)!
    return [...xml.matchAll(/<p:ph\b[^>]*>/g)].map((m) => m[0])
  }

  it('a deleted layout undone after the save has its part again, date, footer and content boxes included', async () => {
    const original = drawn()
    const { doc, source } = await importPptx(original)
    const layouts = doc.masters!.filter((m) => m.kind === 'layout')
    const unused = layouts.filter((l) => !doc.pages.some((p) => p.layout === l.layout))
    const without = run(
      doc,
      unused.map((l) => ({ op: 'removeLayout', layout: l.layout })),
    )
    const one = await savePptxOnto(without, { bytes: original, source, snapshot: doc })
    // a save between, which has nothing to do with the layouts, keeps them for the undo
    const noted = structuredClone(without)
    noted.pages[0]!.notes = 'Changed'
    const two = await savePptxOnto(noted, {
      bytes: one.bytes,
      source: one.source,
      snapshot: without,
    })
    const three = await savePptxOnto(doc, { bytes: two.bytes, source: two.source, snapshot: noted })
    const xmlOf = async (bytes: Uint8Array, name: string) => {
      const { archive } = await openPptx(bytes)
      return archive.readText(listSlideLayouts(archive).find((l) => l.name === name)!.path)
    }
    for (const { name } of unused) {
      expect((await placeholdersOf(original, name)).length, name).toBeGreaterThan(0)
      expect(await placeholdersOf(three.bytes, name), name).toEqual(
        await placeholdersOf(original, name),
      )
    }
    expect((await xmlOf(three.bytes, unused[0]!.name))!.length).toBeGreaterThan(0)
    expect(listSlideLayouts((await openPptx(three.bytes)).archive)).toHaveLength(layouts.length)
    if (xmllintAvailable())
      expect(newProblems(await validatePptx(original), await validatePptx(three.bytes))).toEqual([])
  })

  it('a copied layout has every placeholder of its original, and the changes made to the copy', async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    const from = doc.masters!.find((m) => m.layout === 'ppt/slideLayouts/slideLayout2.xml')!
    const added = run(doc, [
      { op: 'addLayout', name: 'Same', copy: from.layout },
      { op: 'addLayout', name: 'Changed', copy: from.layout },
    ])
    const index = added.masters!.findIndex((m) => m.name === 'Changed')
    const title = added.masters![index]!.page.elements.find(
      (e) => e.type === 'text' && e.placeholder === 'title',
    )!
    const bar = { type: 'shape', id: 'bar', x: 0, y: 0, width: 100, height: 20, fill: '#123456' }
    const edited = run(added, [
      {
        op: 'editMasters',
        ops: [
          { op: 'updateElement', id: title.id, set: { fontFamily: 'Georgia', x: 200 } },
          { op: 'addElement', page: index, element: bar },
          { op: 'setBackground', page: index, fill: '#abcdef', hideGraphics: true },
        ],
      },
    ])
    const { bytes } = await savePptxOnto(edited, { bytes: original, source, snapshot: doc })
    const phs = await placeholdersOf(original, from.name)
    expect(phs.some((ph) => ph.includes('type="dt"'))).toBe(true)
    expect(await placeholdersOf(bytes, 'Same')).toEqual(phs)
    expect(await placeholdersOf(bytes, 'Changed')).toEqual(phs)
    const { archive } = await openPptx(bytes)
    const xml = archive.readText(listSlideLayouts(archive).find((l) => l.name === 'Changed')!.path)!
    expect(xml).toContain('typeface="Georgia"')
    expect(xml.toUpperCase()).toContain('123456')
    expect(xml.toUpperCase()).toContain('ABCDEF')
    expect(xml).toMatch(/<p:sldLayout\b[^>]*showMasterSp="0"/)
    // the original stays as it was
    expect(archive.readText(from.layout!)).toBe(
      (await openPptx(original)).archive.readText(from.layout!),
    )
    if (xmllintAvailable())
      expect(newProblems(await validatePptx(original), await validatePptx(bytes))).toEqual([])
  })

  it('every layout copied and recoloured keeps its placeholders, its source deleted in the same save or not', async () => {
    const original = drawn()
    const { doc, source } = await importPptx(original)
    for (const layout of doc.masters!.filter((m) => m.kind === 'layout')) {
      const used = doc.pages.some((p) => p.layout === layout.layout)
      for (const gone of used ? [false] : [false, true]) {
        const copied = run(doc, [{ op: 'addLayout', name: 'Dark', copy: layout.layout }])
        const boxes = copied
          .masters!.find((m) => m.name === 'Dark')!
          .page.elements.filter((e) => e.type === 'text' && e.placeholder)
        const dark = run(copied, [
          ...(boxes.length
            ? [
                {
                  op: 'editMasters',
                  ops: boxes.map((e) => ({
                    op: 'updateElement',
                    id: e.id,
                    set: { color: '#aa1122' },
                  })),
                },
              ]
            : []),
          ...(gone ? [{ op: 'removeLayout', layout: layout.layout }] : []),
        ])
        const saved = await savePptxOnto(dark, { bytes: original, source, snapshot: doc })
        const said = `${layout.name}, source deleted: ${gone}`
        expect(await placeholdersOf(saved.bytes, 'Dark'), said).toEqual(
          await placeholdersOf(original, layout.name),
        )
        expect(saved.notice, said).toEqual([])
      }
    }
  })

  it('a copy of a copy keeps the placeholders of the file, in the same save and after one', async () => {
    const original = drawn()
    const { doc, source } = await importPptx(original)
    const phs = await placeholdersOf(original, 'Two Content')
    const base = { bytes: original, source, snapshot: doc }
    const one = run(doc, [{ op: 'addLayout', name: 'One', copy: 'Two Content' }])
    const two = run(one, [{ op: 'addLayout', name: 'Two', copy: 'One' }])
    expect(await placeholdersOf((await savePptxOnto(two, base)).bytes, 'Two')).toEqual(phs)
    // the copy between deleted before any save, one with a box deleted and one added
    const between = run(one, [
      {
        op: 'editMasters',
        ops: [
          {
            op: 'addElement',
            page: one.masters!.findIndex((m) => m.name === 'One'),
            element: { type: 'shape', id: 'bar', x: 0, y: 0, width: 9, height: 9, fill: '#123456' },
          },
        ],
      },
    ])
    const without = run(between, [
      { op: 'addLayout', name: 'Two', copy: 'One' },
      { op: 'removeLayout', layout: 'One' },
    ])
    const alone = await savePptxOnto(without, base)
    expect(await placeholdersOf(alone.bytes, 'Two')).toEqual(phs)
    expect(alone.notice).toEqual([])
    const drawnShapes = (await importPptx(alone.bytes)).doc.masters!.find((m) => m.name === 'Two')!
    expect(drawnShapes.page.elements.filter((e) => e.type === 'shape')).toHaveLength(1)
    const first = await savePptxOnto(one, base)
    const next = await savePptxOnto(two, {
      bytes: first.bytes,
      source: first.source,
      snapshot: one,
    })
    expect(await placeholdersOf(next.bytes, 'Two')).toEqual(phs)
  })

  it('a copied layout has its shapes in the order the deck has them', async () => {
    const original = drawn()
    const { doc, source } = await importPptx(original)
    const copied = structuredClone(
      run(doc, [{ op: 'addLayout', name: 'Order', copy: 'Two Content' }]),
    )
    const order = (d: ArtboardDocument) =>
      d.masters!.find((m) => m.name === 'Order')!.page.elements.map((e) => e.name)
    copied.masters!.find((m) => m.name === 'Order')!.page.elements.reverse()
    const { bytes } = await savePptxOnto(copied, { bytes: original, source, snapshot: doc })
    expect(order((await importPptx(bytes)).doc)).toEqual(order(copied))
  })

  it('a date, footer or number box a layout cannot keep, or whose change it cannot take, is in the notice', async () => {
    const original = drawn()
    const { doc, source } = await importPptx(original)
    const base = { bytes: original, source, snapshot: doc }
    const copied = structuredClone(
      run(doc, [{ op: 'addLayout', name: 'Mine', copy: 'Two Content' }]),
    )
    const mine = copied.masters!.find((m) => m.name === 'Mine')!
    const date = mine.page.elements.find((e) => e.type === 'text' && e.field)!
    ;(date as { color: string }).color = '#aa1122'
    const changed = await savePptxOnto(copied, base)
    expect(changed.notice.map((n) => [n.kind, n.element])).toEqual([['text', date.name]])
    expect(await placeholdersOf(changed.bytes, 'Mine')).toEqual(
      await placeholdersOf(original, 'Two Content'),
    )
    // without the mark of its source nothing is guessed: written anew
    delete mine.copyOf
    const anew = await savePptxOnto(copied, base)
    const boxes = mine.page.elements.filter((e) => e.type === 'text' && (e.field || e.footer))
    expect(anew.notice.map((n) => n.element)).toEqual(boxes.map((e) => e.name))
    expect(
      (await placeholdersOf(anew.bytes, 'Mine')).some((ph) => /"(dt|ftr|sldNum)"/.test(ph)),
    ).toBe(false)
  })

  it("an added layout's picture leaves the file with it, and an undo after the save writes both again", async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const added = run(doc, [{ op: 'addLayout', name: 'Photo' }])
    const page = added.masters!.find((m) => m.name === 'Photo')!.page
    page.elements.push(createImage({ x: 0, y: 0, width: 100, height: 100, src: png }))
    const media = (bytes: Uint8Array) =>
      Object.keys(unzipSync(bytes)).filter((path) => /^ppt\/media\/./.test(path))
    const one = await savePptxOnto(added, {
      bytes: original,
      source,
      snapshot: structuredClone(doc),
    })
    expect(media(one.bytes)).toHaveLength(media(original).length + 1)
    const without = run(added, [{ op: 'removeLayout', layout: 'Photo' }])
    const two = await savePptxOnto(without, {
      bytes: one.bytes,
      source: one.source,
      snapshot: added,
    })
    expect(media(two.bytes)).toHaveLength(media(original).length)
    const three = await savePptxOnto(added, {
      bytes: two.bytes,
      source: two.source,
      snapshot: without,
    })
    expect(media(three.bytes)).toHaveLength(media(original).length + 1)
    expect(listSlideLayouts((await openPptx(three.bytes)).archive).map((l) => l.name)).toContain(
      'Photo',
    )
    if (xmllintAvailable())
      expect(newProblems(await validatePptx(original), await validatePptx(three.bytes))).toEqual([])
  })

  it('a layout whose name holds a raw > is renamed whole', async () => {
    // XML allows a raw > in an attribute: the file's own name for its second layout
    const files = unzipSync(business())
    const path = 'ppt/slideLayouts/slideLayout2.xml'
    files[path] = strToU8(
      strFromU8(files[path]!).replace(/<p:cSld name="[^"]*"/, '<p:cSld name="A > B"'),
    )
    const original = zipSync(files)
    const { doc, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const lp = doc.masters!.find((m) => m.layout === path)!
    expect(lp.name).toBe('A > B')
    const renamed = run(doc, [{ op: 'renameLayout', layout: path, name: 'Plain' }])
    const { bytes } = await savePptxOnto(renamed, base)
    const xml = strFromU8(unzipSync(bytes)[path]!)
    expect(xml).toContain('<p:cSld name="Plain">')
    expect(xml).not.toContain(' B">')
  })

  it("editing the master leaves slides of another master's layout as they are", async () => {
    const { doc } = await importPptx(business())
    // as an import gives the slides of a second master: a layout outside these masters,
    // with that master's own shapes as the slide's copies
    const other = 'ppt/slideLayouts/slideLayout99.xml'
    doc.layouts = [...(doc.layouts ?? []), { id: other, name: 'Other', placeholders: [] }]
    const theirs = Object.assign(createShape({ x: 10, y: 10, width: 50, height: 50 }), {
      id: 'their-logo',
      master: true,
      locked: true,
    })
    doc.pages[1] = {
      ...doc.pages[1]!,
      layout: other,
      elements: [theirs, ...doc.pages[1]!.elements],
    }
    const own = doc.pages[1]!.elements
    const background = doc.pages[1]!.background
    const after = run(doc, [
      {
        op: 'editMasters',
        ops: [
          {
            op: 'addElement',
            page: 0,
            element: { type: 'shape', id: 'logo', x: 1, y: 1, width: 40, height: 40 },
          },
          { op: 'setBackground', page: 0, fill: '#123456' },
        ],
      },
    ])
    expect(after.pages[1]!.elements).toEqual(own)
    expect(after.pages[1]!.background).toEqual(background)
    expect(after.layouts!.map((l) => l.id)).toContain(other)
    // a slide of the edited master shows the new logo
    expect(after.pages[0]!.elements.some((e) => e.master && e.x === 1)).toBe(true)
  })
})

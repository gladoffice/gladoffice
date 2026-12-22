// SPDX-License-Identifier: Apache-2.0
// The agent's master ops on export (docs/spec/agent-editors.md, Slide masters and layouts;
// docs/spec/pptx-mapping.md, Slide master and layouts on export).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createPage,
  createShape,
  createText,
  type ArtboardDocument,
} from '@gladoffice/artboard/model'
import { applyDesignOps } from '@gladoffice/artboard/agent/design-ops'
import { listSlideLayouts, openPptx } from '@gladoffice/pptx-engine'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const business = () =>
  new Uint8Array(
    readFileSync(
      resolve(import.meta.dirname, '../../pptx-engine/tests/fixtures/01_standard_business.pptx'),
    ),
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

  it('an opened PowerPoint file keeps layout renames and master edits over two saves, and refuses adding or deleting a layout', async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const layouts = doc.masters!.filter((m) => m.kind === 'layout')
    // its layouts are the file's parts: none is added or deleted
    for (const op of [
      { op: 'addLayout', name: 'Quote' },
      { op: 'removeLayout', layout: 'Vertical Title and Text' },
    ]) {
      const out = applyDesignOps(doc, [op])
      expect('failure' in out && out.failure.error).toMatch(/PowerPoint file/)
    }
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
    const xml = opened.deck.slides.map((s) => opened.archive.readText(s.path) ?? '').join('')
    expect(xml.toUpperCase()).toContain('A1B2C3')
    expect(back.doc.pages).toHaveLength(doc.pages.length)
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

// SPDX-License-Identifier: Apache-2.0
// The agent's master ops on export (docs/spec/agent-editors.md, Slide masters and layouts;
// docs/spec/pptx-mapping.md, Slide master and layouts on export).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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

  it('layouts the agent renamed and added are saved into an opened PowerPoint file', async () => {
    const original = business()
    const { doc, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const layouts = doc.masters!.filter((m) => m.kind === 'layout')
    const renamed = run(doc, [
      { op: 'renameLayout', layout: layouts[1]!.layout!, name: 'Agenda page' },
    ])
    // a rename alone keeps the original's parts
    const named = await importPptx((await savePptxOnto(renamed, base)).bytes)
    expect(named.doc.masters!.map((m) => m.name)).toContain('Agenda page')
    expect(named.doc.masters!.filter((m) => m.kind === 'layout')).toHaveLength(layouts.length)

    const edited = run(renamed, [
      { op: 'addLayout', name: 'Quote', placeholders: ['title', 'body'] },
      { op: 'setSlideLayout', page: 0, layout: 'Quote' },
    ])
    const back = await importPptx((await savePptxOnto(edited, base)).bytes)
    const names = back.doc.masters!.filter((m) => m.kind === 'layout').map((m) => m.name)
    expect(names).toHaveLength(layouts.length + 1)
    expect(names).toEqual(expect.arrayContaining(['Agenda page', 'Quote']))
    const quote = back.doc.masters!.find((m) => m.name === 'Quote')!
    expect(back.doc.pages[0]!.layout).toBe(quote.layout)
    expect(back.doc.pages).toHaveLength(doc.pages.length)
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

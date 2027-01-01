// SPDX-License-Identifier: Apache-2.0
// Custom slide shows in PowerPoint files (docs/spec/editors.md, Custom slide shows).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDocument, createPage, createShape } from '@gladoffice/artboard/model'
import {
  getSlideActions,
  setElementActions,
  openPptx,
  readShowSetup,
  savePptx,
  setShowSetup,
} from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')

describe('custom slide shows', () => {
  it('a new show does not inherit the deleted client show’s selection', async () => {
    const original = createDocument({ width: 1920, height: 1080, name: 'Shows' })
    original.pages.push(createPage())
    original.show = { loop: true }
    original.customShows = [{ id: 'client', name: 'Client only', pages: [original.pages[0]!.id] }]
    const opened = await openPptx((await exportPptx(original)).bytes)
    expect(setShowSetup(opened, { ...readShowSetup(opened), customShow: 0 })).toBe(true)
    const bytes = await savePptx(opened)
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    delete doc.customShows
    const first = await savePptxOnto(doc, { bytes, source, snapshot })
    const base = { bytes: first.bytes, source: first.source, snapshot: structuredClone(doc) }
    doc.customShows = [{ id: 'internal', name: 'Internal only', pages: [doc.pages[1]!.id] }]
    const saved = await savePptxOnto(doc, base)
    const back = await openPptx(saved.bytes)
    expect(back.archive.readText('ppt/presentation.xml')).toContain('name="Internal only" id="0"')
    expect(readShowSetup(back)).toMatchObject({ customShow: null, loop: true })
  })

  it('undoing a saved deletion starts the presentation with Client again', async () => {
    const original = createDocument({ width: 1920, height: 1080, name: 'Shows' })
    original.pages.push(createPage())
    original.show = { loop: true }
    original.customShows = [{ id: 'client', name: 'Client', pages: [original.pages[0]!.id] }]
    const opened = await openPptx((await exportPptx(original)).bytes)
    expect(setShowSetup(opened, { ...readShowSetup(opened), customShow: 0 })).toBe(true)
    const bytes = await savePptx(opened)
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    delete doc.customShows
    const base = { bytes, source, snapshot }
    const first = await savePptxOnto(doc, base)
    expect(readShowSetup(await openPptx(first.bytes)).customShow).toBeNull()
    // another slide, so the shows are written again
    const saved = await savePptxOnto(
      { ...snapshot, pages: [...snapshot.pages, createPage()] },
      base,
    )
    expect(readShowSetup(await openPptx(saved.bytes))).toMatchObject({ customShow: 0, loop: true })
  })

  it('custom shows round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Shows' })
    doc.pages = [createPage(), createPage(), createPage()]
    const [a, b, c] = doc.pages.map((p) => p.id)
    doc.customShows = [
      { id: 's1', name: 'Short & sweet', pages: [c!, a!] },
      { id: 's2', name: 'Middle', pages: [b!] },
    ]
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const pres = strFromU8(unzipSync(bytes)['ppt/presentation.xml']!)
    expect(pres).toContain('<p:custShow name="Short &amp; sweet" id="0">')
    const { doc: back } = await importPptx(bytes)
    const order = (pages: string[]) => pages.map((id) => back.pages.findIndex((p) => p.id === id))
    expect(back.customShows!.map((s) => [s.name, order(s.pages)])).toEqual([
      ['Short & sweet', [2, 0]],
      ['Middle', [1]],
    ])
  })

  it('a Client button cannot open Staff after deleting Client and saving', async () => {
    const original = createDocument({ width: 1920, height: 1080, name: 'Shows' })
    original.pages.push(createPage())
    original.pages[0]!.elements.push(createShape({ name: 'Client' }))
    original.customShows = [{ id: 'client', name: 'Client', pages: [original.pages[0]!.id] }]
    const opened = await openPptx((await exportPptx(original)).bytes)
    const button = opened.deck.slides[0]!.elements[0]!
    setElementActions(opened, 0, button.id, { click: { link: { kind: 'customshow', id: 0 } } })
    const bytes = await savePptx(opened)
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    delete doc.customShows
    const first = await savePptxOnto(doc, { bytes, source, snapshot })
    const base = { ...first, snapshot: structuredClone(doc) }
    doc.customShows = [{ id: 'staff', name: 'Staff', pages: [doc.pages[1]!.id] }]
    const saved = await savePptxOnto(doc, base)
    const back = await openPptx(saved.bytes)
    expect(getSlideActions(back, 0)[0]?.click?.link).toMatchObject({ kind: 'customshow', id: 0 })
    expect(back.archive.readText('ppt/presentation.xml')).toContain('name="Staff" id="1"')
  })

  it('saving onto a deck rewrites the shows only when they or the slides changed', async () => {
    const original = new Uint8Array(
      readFileSync(resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')),
    )
    const { doc, source } = await importPptx(original)
    expect(doc.customShows).toBeUndefined()
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const pres = (b: Uint8Array) => strFromU8(unzipSync(b)['ppt/presentation.xml']!)
    expect(pres((await savePptxOnto(doc, base)).bytes)).toBe(pres(original))
    doc.customShows = [{ id: 'x', name: 'Two', pages: [doc.pages[1]!.id, doc.pages[0]!.id] }]
    const saved = (await savePptxOnto(doc, base)).bytes
    if (xmllintAvailable()) expect(await validatePptx(saved)).toEqual([])
    const reopened = await importPptx(saved)
    const back = reopened.doc
    expect(back.customShows![0]!.pages).toEqual([back.pages[1]!.id, back.pages[0]!.id])
    // a slide deleted afterwards drops out of the show, not a dangling relationship
    const base2: PptxBase = {
      bytes: saved,
      source: reopened.source,
      snapshot: structuredClone(back),
    }
    back.pages.splice(1, 1)
    back.customShows![0]!.pages = back.customShows![0]!.pages.filter((id) =>
      back.pages.some((p) => p.id === id),
    )
    const after = await importPptx((await savePptxOnto(back, base2)).bytes)
    expect(after.doc.customShows![0]!.pages).toEqual([after.doc.pages[0]!.id])
  })

  /** The fixture with smart tags and a custom show PowerPoint numbered 5. */
  const withShow = () => {
    const zip = unzipSync(
      new Uint8Array(
        readFileSync(
          resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx'),
        ),
      ),
    )
    const name = 'ppt/presentation.xml'
    zip[name] = strToU8(
      strFromU8(zip[name]!).replace(
        /<p:notesSz\b[^>]*\/>/,
        (notesSz) =>
          `${notesSz}<p:smartTags r:id="rId7"/><p:custShowLst><p:custShow name="Five" id="5">` +
          '<p:sldLst><p:sld r:id="rId8"/></p:sldLst></p:custShow></p:custShowLst>',
      ),
    )
    return zipSync(zip)
  }

  it('custom shows keep their ids, and new ones take free ids after smartTags', async () => {
    const bytes = withShow()
    const { doc, source } = await importPptx(bytes)
    expect(doc.customShows!.map((s) => s.name)).toEqual(['Five'])
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    doc.customShows = [{ id: 'new', name: 'New', pages: [doc.pages[0]!.id] }, ...doc.customShows!]
    const saved = (await savePptxOnto(doc, base)).bytes
    const pres = strFromU8(unzipSync(saved)['ppt/presentation.xml']!)
    expect(pres).toContain('<p:custShow name="New" id="0">')
    expect(pres).toContain('<p:custShow name="Five" id="5">')
    expect(pres.indexOf('<p:smartTags')).toBeLessThan(pres.indexOf('<p:custShowLst>'))
    if (xmllintAvailable()) expect(await validatePptx(saved)).toEqual([])
  })
})

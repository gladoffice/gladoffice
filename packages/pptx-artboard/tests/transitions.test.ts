// SPDX-License-Identifier: Apache-2.0
// Slide transitions (docs/spec/parity/slides-replacement.md, Transitions).
import { describe, expect, it } from 'vitest'
import { createDocument, createPage, type TransitionEffect } from '@gladoffice/artboard/model'
import { getSections, openPptx, savePptx, setSections } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { compatReasons, exportPptx, importPptx, savePptxOnto } from '../src/index'

describe('transitions round-trip through PowerPoint', () => {
  it('circle, cover, uncover, dissolve and random come back as themselves', async () => {
    const effects: TransitionEffect[] = ['circle', 'cover', 'uncover', 'dissolve', 'random']
    const doc = createDocument({ width: 1920, height: 1080, name: 'Transitions' })
    doc.pages = effects.map((effect) => ({
      ...createPage(),
      transition: { effect, duration: 500 },
    }))
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    // Uncover is PowerPoint's pull
    expect((await openPptx(bytes)).deck.slides[2]!.bodySuffix).toContain('<p:pull')
    const { doc: back } = await importPptx(bytes)
    expect(back.pages.map((p) => p.transition?.effect)).toEqual(effects)
  })
})

describe('slide timings', () => {
  it('slide timings round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Timings' })
    doc.pages = [
      { ...createPage(), advanceAfter: 3000, transition: { effect: 'fade', duration: 500 } },
      { ...createPage(), advanceAfter: 1500 },
      createPage(),
    ]
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const { doc: back } = await importPptx(bytes)
    expect(back.pages.map((p) => p.advanceAfter)).toEqual([3000, 1500, undefined])
  })
})

describe('sections', () => {
  it('swapping the last slides of two sections keeps both sections', async () => {
    const original = createDocument({ width: 1920, height: 1080, name: 'Sections' })
    original.pages = [createPage(), createPage(), createPage(), createPage()]
    original.sections = [
      { id: 'a', name: 'Intro', start: original.pages[0]!.id },
      { id: 'b', name: 'Results', start: original.pages[2]!.id },
    ]
    const { bytes } = await exportPptx(original)
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    const [a, b, c, d] = doc.pages
    doc.pages = [a!, d!, c!, b!]
    const saved = await savePptxOnto(doc, { bytes, source, snapshot })
    const { doc: back } = await importPptx(saved.bytes)
    expect(
      back.sections?.map((s) => [s.name, back.pages.findIndex((p) => p.id === s.start)]),
    ).toEqual([
      ['Intro', 0],
      ['Results', 2],
    ])
  })

  it('swapping slides within Now keeps the empty Later section and both section IDs', async () => {
    const original = createDocument({ width: 1920, height: 1080, name: 'Sections' })
    original.pages = [createPage(), createPage(), createPage()]
    const opened = await openPptx((await exportPptx(original)).bytes)
    setSections(opened, [
      { id: '', name: 'Now', slideIndices: [0, 1, 2] },
      { id: '', name: 'Later', slideIndices: [] },
    ])
    const before = getSections(opened)
    const bytes = await savePptx(opened)
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    const [a, b, c] = doc.pages
    doc.pages = [a!, c!, b!]
    const saved = await savePptxOnto(doc, { bytes, source, snapshot })
    expect(getSections(await openPptx(saved.bytes))).toEqual(before)
  })

  it('sections round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Sections' })
    doc.pages = [createPage(), createPage(), createPage()]
    doc.sections = [
      { id: 'a', name: 'Intro', start: doc.pages[0]!.id },
      { id: 'b', name: 'Results', start: doc.pages[1]!.id },
    ]
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const { doc: back } = await importPptx(bytes)
    expect(
      back.sections!.map((s) => [s.name, back.pages.findIndex((p) => p.id === s.start)]),
    ).toEqual([
      ['Intro', 0],
      ['Results', 1],
    ])
  })
})

describe('Morph', () => {
  it('morph round-trips through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Morph' })
    doc.pages = [createPage(), { ...createPage(), transition: { effect: 'morph', duration: 1500 } }]
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const opened = await openPptx(bytes)
    const xml = opened.deck.slides[1]!.bodySuffix
    // PowerPoint's own namespace for p159
    expect(xml).toContain(
      'xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main"',
    )
    expect(xml).toContain('<p159:morph option="byObject"/>')
    expect(xml).toContain('p14:dur="1500"')
    expect(compatReasons(opened)).toEqual([])
    const { doc: back } = await importPptx(bytes)
    expect(back.pages[1]!.transition).toEqual({ effect: 'morph', duration: 1500 })
  })
})

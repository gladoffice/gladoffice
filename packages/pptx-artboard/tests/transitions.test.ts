// SPDX-License-Identifier: Apache-2.0
// Slide transitions (docs/spec/parity/slides-replacement.md, Transitions).
import { describe, expect, it } from 'vitest'
import { createDocument, createPage, type TransitionEffect } from '@gladoffice/artboard/model'
import { openPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx } from '../src/index'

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

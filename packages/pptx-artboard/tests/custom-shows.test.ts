// SPDX-License-Identifier: Apache-2.0
// Custom slide shows in PowerPoint files (docs/spec/editors.md, Custom slide shows).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDocument, createPage } from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')

describe('custom slide shows', () => {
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
})

// SPDX-License-Identifier: Apache-2.0
// Slide Master view with PowerPoint files (docs/spec/editors.md, Slide Master view).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { propagateMasters, type TextElement } from '@gladoffice/artboard/model'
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

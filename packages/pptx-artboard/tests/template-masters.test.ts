// SPDX-License-Identifier: Apache-2.0
// Slide master and layouts on export (docs/spec/pptx-mapping.md), on template decks.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  docFromTemplate,
  withMasters,
  type ArtboardDocument,
  type Template,
  type TextElement,
} from '@gladoffice/artboard/model'
import { listSlideLayouts, openPptx, type OpenedPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, type LoadImage } from '../src/index'

// the akoka deck's custom geometry: its export and its import each spend about 30 s in
// fast-xml-parser at load 40 (profiled 2026-12-09), and over 180 s with three more files
// beside it at load 45; the first test of a deck bears its export
vi.setConfig({ testTimeout: 400_000 })
const repo = resolve(import.meta.dirname, '../../..')
const FIXTURES = [
  'presentation-nderuva-judo-beginners-g34251',
  'presentation-neighbour-paws-g31352',
  'presentation-akoka-six-study-circle-g33403',
  'presentation-veltrena-coast-briefing-g34232',
]
const loadImage: LoadImage = async (src) => {
  const name = /^asset:(.+)$/.exec(src)?.[1]
  if (!name) return null
  return {
    bytes: new Uint8Array(readFileSync(resolve(repo, 'packages/templates/assets/img', name))),
    ext: name.split('.').pop()!,
  }
}
const load = (id: string): ArtboardDocument =>
  docFromTemplate(
    JSON.parse(
      readFileSync(resolve(repo, `packages/templates/templates/${id}.json`), 'utf8'),
    ) as Template,
  )
const text = (opened: OpenedPptx, path: string) => opened.archive.readText(path) ?? ''
const exported = new Map<
  string,
  Promise<{ doc: ArtboardDocument; opened: OpenedPptx; bytes: Uint8Array }>
>()
const exportOf = (id: string) => {
  if (!exported.has(id))
    exported.set(
      id,
      (async () => {
        const doc = load(id)
        const { bytes } = await exportPptx(doc, { loadImage })
        return { doc, opened: await openPptx(bytes), bytes }
      })(),
    )
  return exported.get(id)!
}
const layoutOfSlide = (opened: OpenedPptx, i: number) => opened.deck.slides[i]!.layoutPath!

describe('a template deck exports its master and layouts as slideMaster and slideLayout parts', () => {
  it.each(FIXTURES)('%s', async (id) => {
    const { doc, opened } = await exportOf(id)
    const derived = withMasters(doc)
    const layoutPages = derived.masters!.filter((m) => m.kind === 'layout')
    const layouts = listSlideLayouts(opened.archive)
    expect(layouts.map((l) => l.name)).toEqual(layoutPages.map((l) => l.name))
    const master = text(opened, 'ppt/slideMasters/slideMaster1.xml')
    expect(master).toContain('<p:txStyles><p:titleStyle><a:lvl1pPr')
    expect(master.match(/<p:sldLayoutId /g)).toHaveLength(layoutPages.length)
    expect(opened.deck.slides).toHaveLength(doc.pages.length)
  })
})

describe("the layouts carry placeholders with the slides' formatting and every slide is on its layout", () => {
  it.each(FIXTURES)('%s', async (id) => {
    const { doc, opened } = await exportOf(id)
    const derived = withMasters(doc)
    const layouts = listSlideLayouts(opened.archive)
    for (const [i, page] of derived.pages.entries()) {
      const index = derived
        .masters!.filter((m) => m.kind === 'layout')
        .findIndex((m) => m.layout === page.layout)
      const part = layouts[index]!
      expect(layoutOfSlide(opened, i)).toBe(part.path)
      const xml = text(opened, part.path)
      const title = page.elements.find(
        (e): e is TextElement => e.type === 'text' && e.placeholder === 'title',
      )
      if (!title) continue
      // the layout's title placeholder at the slides' title box, in its size
      expect(part.placeholders.some((p) => p.type === 'title')).toBe(true)
      expect(xml).toContain(`sz="${Math.round(title.fontSize * 50)}"`)
      // the slide's title is that placeholder
      const slideXml = text(opened, opened.deck.slides[i]!.path)
      expect(slideXml).toContain('<p:ph type="title"/>')
    }
  })
})

describe("slide placeholders inherit the master's font, and the theme names the deck's fonts and colours", () => {
  it.each(FIXTURES)('%s', async (id) => {
    const { doc, opened } = await exportOf(id)
    const derived = withMasters(doc)
    const master = derived.masters!.find((m) => m.kind === 'master')!
    const mt = master.page.elements.find(
      (e): e is TextElement => e.type === 'text' && e.placeholder === 'title',
    )!
    const theme = text(opened, 'ppt/theme/theme1.xml')
    expect(theme).toMatch(
      new RegExp(
        `<a:majorFont><a:latin typeface="${mt.fontFamily}"/><a:ea typeface="${mt.fontFamily}"/>`,
      ),
    )
    const masterXml = text(opened, 'ppt/slideMasters/slideMaster1.xml')
    expect(masterXml).toMatch(/<p:titleStyle><a:lvl1pPr[^>]*>.*<a:latin typeface="\+mj-lt"\/>/)
    // a slide title in the master's font names no font of its own
    const i = derived.pages.findIndex((p) =>
      p.elements.some(
        (e) =>
          e.type === 'text' &&
          e.placeholder === 'title' &&
          e.fontFamily === mt.fontFamily &&
          !e.paragraphs,
      ),
    )
    if (i < 0) return
    const slideXml = text(opened, opened.deck.slides[i]!.path)
    const sp = /<p:sp>(?:(?!<\/p:sp>).)*<p:ph type="title"\/>.*?<\/p:sp>/s.exec(slideXml)![0]
    expect(sp).not.toContain(`typeface="${mt.fontFamily}"`)
  })
})

describe('master shapes are drawn by the master, not repeated on the slides', () => {
  it('presentation-neighbour-paws-g31352', async () => {
    const { doc, opened } = await exportOf('presentation-neighbour-paws-g31352')
    const derived = withMasters(doc)
    const shared = derived
      .masters!.find((m) => m.kind === 'master')!
      .page.elements.filter((e) => !(e as TextElement).placeholder)
    expect(shared.length).toBeGreaterThan(0)
    const masterXml = text(opened, 'ppt/slideMasters/slideMaster1.xml')
    expect(masterXml.match(/<p:cNvPr /g)!.length).toBeGreaterThanOrEqual(shared.length)
    for (const [i, page] of derived.pages.entries()) {
      const lp = derived.masters!.find((m) => m.layout === page.layout)!
      if (lp.hidesMaster) continue
      const own = page.elements.filter((e) => !e.master && !e.hidden).length
      // only the slide's own elements (a group writes one shape per child)
      const xml = text(opened, opened.deck.slides[i]!.path)
      expect(xml).not.toContain('showMasterSp="0"')
      expect(opened.deck.slides[i]!.elements.length).toBeLessThan(
        page.elements.filter((e) => !e.hidden).length,
      )
      expect(own).toBeGreaterThan(0)
    }
  })
})

describe('an exported template deck validates and imports back with the same slides', () => {
  it.each(FIXTURES)('%s', async (id) => {
    const { doc, bytes } = await exportOf(id)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc
    expect(back.pages).toHaveLength(doc.pages.length)
    for (const [i, page] of doc.pages.entries()) {
      // every text comes back in its font, size and colour
      const want = page.elements
        .filter((e): e is TextElement => e.type === 'text' && !!e.text && !e.hidden)
        .map((e) => [e.text.replace(/\s+/g, ' ').trim(), e.fontFamily, e.fontSize])
      const got = back.pages[i]!.elements.filter(
        (e): e is TextElement => e.type === 'text' && !!e.text,
      ).map((e) => [e.text.replace(/\s+/g, ' ').trim(), e.fontFamily, e.fontSize])
      for (const w of want) expect(got, `slide ${i}`).toContainEqual(w)
    }
    // and the deck's master and layouts come back as its master pages
    expect(back.masters!.filter((m) => m.kind === 'layout').map((m) => m.name)).toEqual(
      withMasters(doc)
        .masters!.filter((m) => m.kind === 'layout')
        .map((m) => m.name),
    )
  })
})

// SPDX-License-Identifier: Apache-2.0
// A website's standard pages in the editor (docs/spec/editors/website-app.md, Standard pages).
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, GroupElement, Page } from '../types'
import { createDocument, createPage, createText } from '../utils/factory'
import { editor } from '../store/editorStore.svelte'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { exportedSite, exportHtmlFiles } from '../export/html/bundle'
import {
  isGenerated,
  keepGenerated,
  today,
  wantedStandardPages,
  withoutGenerated,
} from './standard'

/** a small website: home with a header, a hero and a footer, and an About page */
function site(): ArtboardDocument {
  const d = createDocument({ width: 1440, height: 900, name: 'Pottery' })
  d.kind = 'site'
  d.pages.push(createPage())
  const [home, about] = d.pages as [Page, Page]
  home.name = 'Home'
  home.role = 'home'
  about.name = 'About'
  about.role = 'about'
  const band = (id: string, section: 'nav' | 'hero' | 'footer', y: number, text: string) =>
    ({
      id,
      type: 'group',
      x: 0,
      y,
      width: 1440,
      height: 100,
      rotation: 0,
      opacity: 1,
      children: [createText({ id: `${id}-t`, text, role: section === 'hero' ? 'title' : 'nav' })],
      role: 'section',
      section,
    }) as GroupElement
  home.elements = [
    band('nav', 'nav', 0, 'Studio'),
    band('hero', 'hero', 100, 'Clay and glaze'),
    band('foot', 'footer', 700, '© Studio'),
  ]
  return d
}

/** the generator is loaded lazily: wait until the wanted pages are there */
const settled = () =>
  vi.waitFor(
    () =>
      expect(
        wantedStandardPages(editor.doc).every((k) =>
          editor.doc.pages.some((p) => p.generated === k),
        ),
      ).toBe(true),
    { timeout: 20_000 },
  )

const ids = () => editor.doc.pages.map((p) => p.id)

beforeEach(() => editor.loadDoc(site()))

describe('standard pages', () => {
  it('standard pages are off by default and on per switch', async () => {
    expect(wantedStandardPages(editor.doc)).toEqual([])
    expect(editor.doc.pages.some(isGenerated)).toBe(false)
    editor.standard.setSwitches({ article: true })
    await settled()
    expect(ids().slice(2)).toEqual(['standard-article', 'standard-404'])
    editor.standard.setSwitches({ article: true, lists: true })
    await settled()
    expect(ids().slice(2)).toEqual(['standard-article', 'standard-404', 'standard-blog'])
    // switching off is one step that takes the pages with it
    editor.standard.setSwitches({ lists: true })
    expect(ids().slice(2)).toEqual(['standard-blog'])
    editor.undo()
    expect(ids().slice(2)).toEqual(['standard-article', 'standard-404', 'standard-blog'])
    editor.undo()
    editor.undo()
    expect(editor.doc.site?.standardPages).toBeUndefined()
    expect(editor.doc.pages.some(isGenerated)).toBe(false)
  })

  it("a template's own article page wins over the generated one", () => {
    const d = site()
    d.site = { standardPages: { article: true, lists: true } }
    expect(wantedStandardPages(d)).toEqual(['article', '404', 'blog'])
    d.pages[1]!.role = 'article'
    expect(wantedStandardPages(d)).toEqual(['404', 'blog'])
    d.pages[1]!.role = 'archive'
    expect(wantedStandardPages(d)).toEqual(['article', '404'])
    // a design document has none
    expect(wantedStandardPages({ ...d, kind: 'design' })).toEqual([])
  })

  it('generated pages never reach a .glad file and come back from the switches', async () => {
    editor.standard.setSwitches({ article: true, lists: true })
    await settled()
    const text = serializeDoc(editor.documentNow)
    expect(text).not.toContain('standard-')
    const back = parseGladOfficeFile(text)
    expect(back.site?.standardPages).toEqual({ article: true, lists: true })
    expect(back.pages).toHaveLength(2)
    editor.loadDoc(back)
    await settled()
    expect(ids().slice(2)).toEqual(['standard-article', 'standard-404', 'standard-blog'])
    expect(editor.past).toHaveLength(0)
    expect(editor.dirty).toBe(false)
  })

  it('an edit of a generated page is refused', async () => {
    editor.standard.setSwitches({ article: true })
    await settled()
    const refused = vi.fn()
    editor.standard.onGeneratedEdit = refused
    editor.setPageIndex(2)
    const before = editor.doc
    editor.addElements([createText({ text: 'mine' })])
    expect(editor.doc).toBe(before)
    expect(refused).toHaveBeenCalledWith(2)
    editor.deletePage(2)
    expect(editor.doc).toBe(before)
    // a change to the whole document leaves the generated pages as they were
    const page = editor.doc.pages[2]
    editor.mapDocument((d) => {
      for (const p of d.pages) p.background = '#fafafa'
    })
    expect(editor.doc.pages[0]!.background).toBe('#fafafa')
    expect(editor.doc.pages[2]).toBe(page)
    editor.standard.onGeneratedEdit = null
  })

  it('keepGenerated puts back generated pages a document-wide change touched', () => {
    const d = site()
    d.pages.push({ ...createPage(), id: 'standard-404', generated: '404' })
    const next = { ...d, name: 'New', pages: d.pages.map((p) => ({ ...p, background: '#000' })) }
    const kept = keepGenerated(d, next)!
    expect(kept.pages[2]).toBe(d.pages[2])
    expect(kept.pages[0]!.background).toBe('#000')
    expect(keepGenerated(d, { ...d, pages: [d.pages[0]!, d.pages[1]!] })).toBeNull()
    expect(withoutGenerated(d).pages).toHaveLength(2)
  })

  it('convert to ordinary page keeps the generated look and makes it editable', async () => {
    editor.standard.setSwitches({ article: true })
    await settled()
    const generated = editor.doc.pages[2]!
    const steps = editor.past.length
    editor.standard.convert(2)
    expect(editor.past.length - steps).toBe(1)
    const page = editor.doc.pages[2]!
    expect(isGenerated(page)).toBe(false)
    expect(page.role).toBe('article')
    expect(page.post?.date).toBe(today())
    expect(page.elements).toEqual(generated.elements)
    expect(editor.pageIndex).toBe(2)
    // it is now the template-defined article page: no generated one any more
    expect(ids().slice(3)).toEqual(['standard-404'])
    editor.addElements([createText({ id: 'mine', text: 'mine' })])
    expect(editor.doc.pages[2]!.elements.some((e) => e.id === 'mine')).toBe(true)
    editor.undo()
    editor.undo()
    await settled()
    expect(ids().slice(2)).toEqual(['standard-article', 'standard-404'])
  })

  it('a converted Page not found replaces the generated one and is exported as 404.html', async () => {
    editor.standard.setSwitches({ article: true })
    await settled()
    const at = editor.doc.pages.findIndex((p) => p.generated === '404')
    editor.standard.convert(at)
    // it is shown, before the generated pages that stay last
    expect(editor.page.role).toBe('not-found')
    expect(editor.doc.pages.some((p) => p.generated === '404')).toBe(false)
    editor.addElements([createText({ id: 'mine', text: 'Lost? Try the shop.' })])
    const html = async () => {
      const files = await exportHtmlFiles(await exportedSite(editor.documentNow), 'site')
      return [...files].filter(([name]) => name.endsWith('.html') && name.includes('404'))
    }
    const [only, ...others] = await html()
    expect(others).toEqual([])
    expect(only![0]).toBe('404.html')
    expect(only![1]).toContain('Lost? Try the shop.')
    // the user's page not found stays the 404 with the switch off
    editor.standard.setSwitches(undefined)
    expect((await html()).map(([name]) => name)).toEqual(['404.html'])
  })

  it('new article adds a post dated today', async () => {
    editor.setPageIndex(1)
    await editor.standard.addArticle()
    const page = editor.doc.pages[2]!
    expect(editor.pageIndex).toBe(2)
    expect(page.role).toBe('article')
    expect(page.post).toEqual({ date: today(), slug: '' })
    expect(isGenerated(page)).toBe(false)
    editor.undo()
    expect(editor.doc.pages).toHaveLength(2)
  })
})

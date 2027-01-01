// SPDX-License-Identifier: Apache-2.0
// The template library an editor opens (docs/spec/editors/design.md, Template library in the editor).
import { describe, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../../host/catalog-types'
import type { Template, TemplateMeta } from '../../types'
import { categoryTree, loadCatalog } from '../../gallery/catalogSearch'
import { GALLERY_DEFAULTS } from '../../gallery/galleryUrl'
import { INTRODUCTION_FILM } from '../../gallery/introduction'
import {
  editorLibrary,
  editorTemplates,
  interleaveCategories,
  MY_TEMPLATES,
  startFilters,
  videosFirst,
} from './scope'

const meta = (id: string, category: string, width = 1920, height = 1080): TemplateMeta =>
  ({ id, name: id, category, tags: [], width, height, palette: [] }) as TemplateMeta

const all = [
  meta('deck', 'presentation'),
  meta('poster', 'poster', 1080, 1350),
  meta('site', 'website', 1440, 900),
  meta('app', 'mobile-app', 390, 844),
  meta('post', 'social-post', 1080, 1080),
  meta('wide', 'video'),
  meta('tall', 'mobile-video', 1080, 1920),
  meta('story', 'social-story', 1080, 1920),
]
const ids = (list: { id: string }[]) => list.map((m) => m.id)

const library = (): TemplateLibrary => ({
  index: all.map(({ id, category }) => ({ id, category })),
  loadCategory: vi.fn(async (category: string) => all.filter((m) => m.category === category)),
  load: vi.fn(async (id: string) => ({ ...all.find((m) => m.id === id)!, pages: [] }) as Template),
  categoryLabel: (id) => id.toUpperCase(),
  categoryGroups: [{ id: 'everything', categories: ['poster', 'website'] }],
})

describe("the editor's template library", () => {
  it('each editor offers its own kinds of template', () => {
    expect(ids(editorTemplates(all, 'deck'))).toEqual(['deck'])
    expect(ids(editorTemplates(all, 'site'))).toEqual(['site', 'app'])
    expect(ids(editorTemplates(all, 'app'))).toEqual(['site', 'app'])
    expect(ids(editorTemplates(all, 'design'))).toEqual(['poster', 'post'])
    // docs/spec/video.md, 1
    expect(ids(editorTemplates(all, 'video'))).toEqual(['deck', 'wide', 'tall', 'story'])
  })

  it("a video's library has its own kinds first, then the presentations", () => {
    const scoped = editorLibrary(library(), 'video', [])
    expect(categoryTree(scoped).map((entry) => entry.id)).toEqual([
      'video',
      'mobile-video',
      'social-story',
      'presentation',
    ])
    expect(ids(videosFirst(editorTemplates(all, 'video')))).toEqual([
      'wide',
      'tall',
      'story',
      'deck',
    ])
  })

  it("Video's library starts with the introduction film", () => {
    const film = meta(INTRODUCTION_FILM, 'video')
    expect(ids(videosFirst(editorTemplates([...all, film], 'video')))).toEqual([
      INTRODUCTION_FILM,
      'wide',
      'tall',
      'story',
      'deck',
    ])
  })

  it("the library starts scoped to the editor's kinds and size", async () => {
    const scoped = editorLibrary(library(), 'design', [])
    expect(ids(scoped.index)).toEqual(['poster', 'post'])
    // the host's groups name other editors' categories: none here
    expect(categoryTree(scoped).map((entry) => entry.id)).toEqual(['poster', 'social-post'])
    expect(ids(await loadCatalog(scoped))).toEqual(['poster', 'post'])
    // where each editor starts
    expect(startFilters('design', { width: 2160, height: 2700 })).toEqual({
      ...GALLERY_DEFAULTS,
      size: 'a:2160x2700',
    })
    expect(startFilters('app', { width: 390, height: 844 }).category).toBe('mobile-app')
    expect(startFilters('site', { width: 1440, height: 900 }).category).toBe('website')
    expect(startFilters('deck', { width: 1920, height: 1080 })).toBe(GALLERY_DEFAULTS)
    expect(startFilters('video', { width: 1920, height: 1080 })).toBe(GALLERY_DEFAULTS)
  })

  it("My templates is the first category of a deck's library, only when there are some", async () => {
    const own = { ...meta('my-1', 'presentation'), pages: [] } as Template
    const host = library()
    expect(editorLibrary(host, 'deck', []).categoryGroups).toBeUndefined()
    const scoped = editorLibrary(host, 'deck', [own])
    expect(categoryTree(scoped).map((entry) => entry.id)).toEqual([MY_TEMPLATES, 'presentation'])
    expect(scoped.categoryLabel?.(MY_TEMPLATES)).toBe('My templates')
    expect(ids(await loadCatalog(scoped))).toEqual(['my-1', 'deck'])
    expect((await scoped.loadCategory(MY_TEMPLATES))[0]!.category).toBe(MY_TEMPLATES)
    // loaded from memory, as the template it is
    expect(await scoped.load('my-1')).toBe(own)
    expect(host.load).not.toHaveBeenCalled()
    // a design has none
    expect(editorLibrary(host, 'design', [own]).index.some((m) => m.id === 'my-1')).toBe(false)
  })

  // owner decision, 2026-12-05
  it("the Design library's All view takes the categories in turn, each in its ranked order", () => {
    const ranked = [
      meta('p1', 'poster'),
      meta('p2', 'poster'),
      meta('p3', 'poster'),
      meta('s1', 'social-post'),
      meta('f1', 'flyer'),
      meta('s2', 'social-post'),
    ]
    expect(ids(interleaveCategories(ranked, ['social-post', 'poster', 'flyer']))).toEqual([
      's1',
      'p1',
      'f1',
      's2',
      'p2',
      'p3',
    ])
    // a category the order does not name follows the named ones, in the list's order
    expect(ids(interleaveCategories(ranked, ['flyer']))).toEqual([
      'f1',
      'p1',
      's1',
      'p2',
      's2',
      'p3',
    ])
    expect(interleaveCategories([], ['poster'])).toEqual([])
  })
})

it("each new My templates list keeps the host's one names loader, so the name registry never grows", async () => {
  const { fetchNamesFor, trackCategories } = await import('../../i18n/template-names')
  const loadNames = vi.fn(async () => ({}))
  const host = { ...library(), loadNames }
  const own = (n: number) => [{ ...meta(`my-${n}`, 'presentation'), pages: [] } as Template]
  fetchNamesFor('fr')
  for (let n = 0; n < 5; n++) trackCategories(editorLibrary(host, 'deck', own(n)), ['presentation'])
  await Promise.resolve()
  expect(loadNames).toHaveBeenCalledTimes(1)
  // My templates have no names file
  const scoped = editorLibrary(host, 'deck', own(9))
  expect(await scoped.loadNames!(MY_TEMPLATES, 'fr')).toEqual({})
  expect(loadNames).toHaveBeenCalledTimes(1)
  fetchNamesFor('en')
})

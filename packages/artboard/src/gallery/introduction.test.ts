// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The introduction film first (docs/spec/template-semantics.md, Importance and the library's
// order), in the gallery that Home and the editors show.
import { cleanup, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { TemplateMeta } from '../types'
import { asksForIntroduction, INTRODUCTION_FILM } from './introduction'

vi.mock('./TemplateCard.svelte', async () => await import('./test/CardStub.svelte'))

beforeAll(() => {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollTo = () => {}
})
afterEach(cleanup)

const { default: GalleryHost } = await import('./test/GalleryHost.svelte')
const { GALLERY_DEFAULTS } = await import('./galleryUrl')

const meta = (id: string, category: string, more: Partial<TemplateMeta> = {}): TemplateMeta => ({
  id,
  name: id,
  category,
  tags: [],
  width: 1920,
  height: 1080,
  palette: ['#ffffff'],
  lang: 'en',
  ...more,
})
const FILM = 'GladOffice Introduction'
const film = meta(INTRODUCTION_FILM, 'video', {
  name: FILM,
  tags: ['product intro', 'browser app', 'collage', 'launch video'],
  i18n: { zh: { name: 'GladOffice 介绍' }, fr: { name: 'Découvrir GladOffice' } },
  description: 'A concert poster in a meadow',
  motions: ['puppet'],
  lang: 'und',
})
const rows = [
  meta('Concert poster', 'poster', { tags: ['concert', 'app', 'collage'] }),
  meta('Introduction', 'presentation'),
  meta('Wedding film', 'video', { tags: ['wedding', 'app'], motions: ['puppet'] }),
  meta('Story', 'social-story'),
  film,
]
const libraryOf = (index: TemplateMeta[]): TemplateLibrary => ({
  index,
  categoryGroups: [
    { id: 'videos', name: () => 'Video', categories: ['video', 'social-story'] },
    { id: 'designs', name: () => 'Design', categories: ['poster'] },
  ],
  loadCategory: async (category) => index.filter((m) => m.category === category),
  loadSearchResources: async () => ({}),
  loadLookNames: async () => ({ puppet: 'Character animation' }),
  loadNames: async (_category, lang): Promise<Record<string, string>> =>
    lang === 'es' ? { [INTRODUCTION_FILM]: 'Conoce GladOffice' } : {},
  loadTranslatedTags: async () => ({
    [INTRODUCTION_FILM]: ['产品介绍', '办公套件', 'suite bureautique'],
  }),
  load: vi.fn(),
})
const library = libraryOf(rows)

async function shown(filters: object, from = library) {
  cleanup()
  render(GalleryHost, {
    library: from,
    onPreview: vi.fn(),
    filters: { ...GALLERY_DEFAULTS, ...filters },
  })
  await waitFor(() => expect(screen.getAllByTestId('card').length).toBeGreaterThan(0))
  return screen.getAllByTestId('card').map((card) => card.dataset.name)
}

it('the introduction film is first where films are browsed, and nowhere else', async () => {
  expect(await shown({ category: 'videos' })).toEqual([FILM, 'Wedding film', 'Story'])
  expect(await shown({ category: 'video' })).toEqual([FILM, 'Wedding film'])
  expect(await shown({ motions: ['puppet'] })).toEqual([FILM, 'Wedding film'])
  expect((await shown({})).at(-1)).toBe(FILM)
})

it('a query puts the introduction film first only when it asks for it', async () => {
  expect((await shown({ query: 'introduction' }))[0]).toBe(FILM)
  expect((await shown({ query: 'concert' }))[0]).toBe('Concert poster')
  expect((await shown({ category: 'videos', query: 'app' }))[0]).toBe('Wedding film')

  for (const query of [
    'GladOffice',
    'intro',
    'product intro',
    'Product introduction',
    'introduction video',
    '介绍',
    'GladOffice介绍',
    '产品介绍',
    'decouvrir',
  ])
    expect(await asksForIntroduction(library, query, 'en'), query).toBe(true)
  expect(await asksForIntroduction(library, 'conoce', 'es')).toBe(true)
  for (const query of [
    'wedding',
    'football',
    'app',
    'video',
    'concert',
    'collage',
    'launch video',
    'suite bureautique',
    '办公套件',
    '公司介绍',
    'introduction to biology',
    'int',
    '婚礼',
    'the',
  ])
    expect(await asksForIntroduction(library, query, 'en'), query).toBe(false)
  // not in the scope searched
  expect(await asksForIntroduction(library, 'intro', 'en', ['poster'])).toBe(false)
})

it('a library without the introduction film keeps its order', async () => {
  const without = libraryOf(rows.filter((m) => m !== film))
  const tags = vi.spyOn(without, 'loadTranslatedTags')
  expect(await shown({ category: 'videos' }, without)).toEqual(['Wedding film', 'Story'])
  expect((await shown({ query: 'introduction' }, without))[0]).toBe('Introduction')
  expect(tags).not.toHaveBeenCalled()
})

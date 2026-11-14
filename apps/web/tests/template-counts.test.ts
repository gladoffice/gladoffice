// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { TEMPLATE_CATEGORIES } from '@gladoffice/templates'
import {
  EDITOR_ENTRY,
  galleryEntries,
  hiddenCategory,
  shownLibrary,
  templateCounts,
} from '../src/template-counts'

it('template counts follow the editor each template opens in', () => {
  const index = ['presentation', 'presentation', 'website', 'mobile-app', 'poster', 'resume'].map(
    (category) => ({ category }),
  )
  expect(templateCounts(index)).toEqual({ slides: 2, web: 2, movie: 0, design: 2, svg: 0 })
})

it('the Video card counts the templates that open as videos (video.md, 2)', () => {
  const index = ['video', 'mobile-video', 'social-story', 'poster'].map((category) => ({
    category,
  }))
  expect(templateCounts(index)).toEqual({ slides: 0, web: 0, movie: 3, design: 1, svg: 0 })
})

it('svg samples count for the SVG card', () => {
  const index = ['svg', 'svg', 'poster'].map((category) => ({ category }))
  expect(templateCounts(index)).toEqual({ slides: 0, web: 0, movie: 0, design: 1, svg: 2 })
})

it('with Video off the gallery has no category that opens as a video (video.md, Feature switch)', () => {
  const library = {
    index: [
      { id: 'a', category: 'video' },
      { id: 'b', category: 'social-story' },
      { id: 'c', category: 'mobile-video' },
      { id: 'd', category: 'poster' },
    ],
    categories: ['video', 'social-story', 'mobile-video', 'poster'],
  }
  expect(shownLibrary(library, false)).toEqual({
    index: [{ id: 'd', category: 'poster' }],
    categories: ['poster'],
  })
  expect(shownLibrary(library, true)).toBe(library)
  expect(hiddenCategory('video', false)).toBe(true)
  expect(hiddenCategory('poster', false)).toBe(false)
  // on by default
  expect(hiddenCategory('video')).toBe(false)
})

// docs/spec/shell.md, Category groups
const everyCategory = [...TEMPLATE_CATEGORIES.map(({ id }) => id), 'svg']

it('every category sits under the editor that opens it; Video only with its switch', () => {
  const entries = galleryEntries(everyCategory)
  expect(entries.map(({ id }) => id)).toEqual(['presentation', 'website-app', 'videos', 'designs'])
  const byId = Object.fromEntries(entries.map((entry) => [entry.id, entry.categories]))
  expect(byId.presentation).toEqual(['presentation'])
  expect(byId['website-app']).toEqual(['website', 'mobile-app'])
  expect(byId.videos).toEqual(['video', 'mobile-video', 'social-story'])
  // the SVG editor's samples stay a plain category, outside every entry
  expect(entries.some((entry) => entry.categories.includes('svg'))).toBe(false)
  // Design keeps the list's own order for the rest, Doc and Worksheet & Sheet included
  expect(byId.designs).toEqual(
    everyCategory.filter(
      (id) => id !== 'svg' && !entries.some((e) => e.id !== 'designs' && e.categories.includes(id)),
    ),
  )
  expect(byId.designs).toEqual(expect.arrayContaining(['doc', 'worksheet', 'poster']))
  // each category once
  expect(entries.flatMap((entry) => entry.categories).sort()).toEqual(
    everyCategory.filter((id) => id !== 'svg').sort(),
  )
  // with Video off the shown library has no video category, so no Video entry
  const library = shownLibrary(
    { index: everyCategory.map((category) => ({ category })), categories: everyCategory },
    false,
  )
  expect(galleryEntries(library.categories).map(({ id }) => id)).toEqual([
    'presentation',
    'website-app',
    'designs',
  ])
})

it("each Home card's template count is its gallery entry's count", () => {
  const index = [
    ...['presentation', 'presentation', 'website', 'mobile-app', 'video', 'social-story'],
    ...['poster', 'resume', 'doc', 'worksheet', 'svg'],
  ].map((category) => ({ category }))
  const counts = templateCounts(index)
  const entries = galleryEntries([...new Set(index.map(({ category }) => category))])
  for (const editor of ['slides', 'web', 'movie', 'design'] as const) {
    const entry = entries.find(({ id }) => id === EDITOR_ENTRY[editor])!
    const inEntry = index.filter(({ category }) => entry.categories.includes(category)).length
    expect(inEntry, editor).toBe(counts[editor])
  }
})

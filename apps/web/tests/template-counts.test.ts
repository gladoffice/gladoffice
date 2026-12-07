// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { TEMPLATE_CATEGORIES } from '@gladoffice/templates'
import {
  EDITOR_ENTRY,
  galleryEntries,
  hiddenCategory,
  homeChips,
  shownLibrary,
  templateCounts,
} from '../src/template-counts'

it('template counts follow the editor each template opens in', () => {
  const index = ['presentation', 'presentation', 'website', 'mobile-app', 'poster', 'resume'].map(
    (category) => ({ category }),
  )
  expect(templateCounts(index)).toEqual({ slides: 2, web: 2, movie: 0, design: 2 })
})

it('the Video card counts the templates that open as videos (video.md, 2)', () => {
  const index = ['video', 'mobile-video', 'social-story', 'poster'].map((category) => ({
    category,
  }))
  expect(templateCounts(index)).toEqual({ slides: 0, web: 0, movie: 3, design: 1 })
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
const everyCategory = TEMPLATE_CATEGORIES.map(({ id }) => id)

it('every category sits under the editor that opens it; Video only with its switch', () => {
  const entries = galleryEntries(everyCategory)
  expect(entries.map(({ id }) => id)).toEqual(['presentation', 'website-app', 'videos', 'designs'])
  const byId = Object.fromEntries(entries.map((entry) => [entry.id, entry.categories]))
  expect(byId.presentation).toEqual(['presentation'])
  expect(byId['website-app']).toEqual(['website', 'mobile-app'])
  expect(byId.videos).toEqual(['video', 'mobile-video', 'social-story'])
  // the SVG assets are not templates (svg-editor.md, SVG assets)
  expect(everyCategory).not.toContain('svg')
  // Design keeps the list's own order for the rest, Printable page (doc) and Worksheet included
  expect(byId.designs).toEqual(
    everyCategory.filter(
      (id) => !entries.some((e) => e.id !== 'designs' && e.categories.includes(id)),
    ),
  )
  expect(byId.designs).toEqual(expect.arrayContaining(['doc', 'worksheet', 'poster']))
  // each category once
  expect(entries.flatMap((entry) => entry.categories).sort()).toEqual([...everyCategory].sort())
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
    ...['poster', 'resume', 'doc', 'worksheet'],
  ].map((category) => ({ category }))
  const counts = templateCounts(index)
  const entries = galleryEntries([...new Set(index.map(({ category }) => category))])
  for (const editor of ['slides', 'web', 'movie', 'design'] as const) {
    const entry = entries.find(({ id }) => id === EDITOR_ENTRY[editor])!
    const inEntry = index.filter(({ category }) => entry.categories.includes(category)).length
    expect(inEntry, editor).toBe(counts[editor])
  }
})

// docs/spec/shell.md, Home strip (owner decision, 2026-11-20)
it('the Video chip comes right after Mobile App, and only with Video on', () => {
  const chips = ['presentation', 'mobile-app', 'flyer']
  expect(homeChips(chips, true)).toEqual(['presentation', 'mobile-app', 'videos', 'flyer'])
  expect(homeChips(chips, false)).toEqual(chips)
  expect(homeChips(['flyer'], true)).toEqual(['flyer', 'videos'])
  expect(EDITOR_ENTRY.movie).toBe('videos')
})

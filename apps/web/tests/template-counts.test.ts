// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { hiddenCategory, shownLibrary, templateCounts } from '../src/template-counts'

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

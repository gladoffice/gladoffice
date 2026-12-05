// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import type { TemplateMeta } from '../../types'
import { interleaveCategories, panelTemplates, templateSizes } from './panelTemplates'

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
const ids = (list: TemplateMeta[]) => list.map((m) => m.id)

it('each editor offers its own kinds of template', () => {
  expect(ids(panelTemplates(all, 'deck'))).toEqual(['deck'])
  expect(ids(panelTemplates(all, 'site'))).toEqual(['site', 'app'])
  expect(ids(panelTemplates(all, 'app'))).toEqual(['site', 'app'])
  expect(ids(panelTemplates(all, 'design'))).toEqual(['poster', 'post'])
})

// owner decision, 2026-11-14 (docs/spec/video.md, 1)
it('the Video panel lists only the video categories and the Design panel none of them', () => {
  expect(ids(panelTemplates(all, 'video'))).toEqual(['wide', 'tall', 'story'])
  expect(ids(panelTemplates(all, 'design'))).not.toContain('story')
})

it('lists the template sizes, most common first', () => {
  const list = [meta('a', 'p'), meta('b', 'p', 1024, 768), meta('c', 'p')]
  expect(templateSizes(list)).toEqual([
    { size: '1920×1080', count: 2 },
    { size: '1024×768', count: 1 },
  ])
})

// owner decision, 2026-12-05 (docs/spec/editors/design.md, Templates panel)
it("the Design panel's All view takes the categories in turn, each in its ranked order", () => {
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
  expect(ids(interleaveCategories(ranked, ['flyer']))).toEqual(['f1', 'p1', 's1', 'p2', 's2', 'p3'])
  expect(interleaveCategories([], ['poster'])).toEqual([])
})

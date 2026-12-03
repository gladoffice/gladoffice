// SPDX-License-Identifier: Apache-2.0
// The AI's template search by kind (docs/spec/ai.md, template_search; video.md, 1).
import { expect, it } from 'vitest'
import type { TemplateMeta } from '../types'
import { templateHits, templateQuery } from './templates'

const meta = (id: string, category: string): TemplateMeta =>
  ({ id, name: id, category, tags: [], width: 1080, height: 1920, palette: [] }) as TemplateMeta

const index = [
  meta('poster', 'poster'),
  meta('wide', 'video'),
  meta('tall', 'mobile-video'),
  meta('story', 'social-story'),
  meta('post', 'social-post'),
]
const ids = (list: TemplateMeta[]) => list.map((m) => m.id)

it('kind design finds none of the video categories and kind video finds only them', () => {
  expect(ids(templateHits(index, null, { query: '', kind: 'design', limit: 20 }))).toEqual([
    'poster',
    'post',
  ])
  expect(ids(templateHits(index, null, { query: '', kind: 'video', limit: 20 }))).toEqual([
    'wide',
    'tall',
    'story',
  ])
})

// review of 2026-12-02: the CLI and MCP search in the query's language (design.md, Names first)
it("a template query takes the query's language, English when none is given", () => {
  expect(templateQuery({ query: 'promesa', lang: 'es' })).toMatchObject({ lang: 'es' })
  expect(templateQuery({ query: 'promise' })).not.toHaveProperty('lang')
  expect(templateQuery({ query: 'promise', lang: 'xx' })).toMatch(/^lang must be/)
})

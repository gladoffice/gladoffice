// SPDX-License-Identifier: Apache-2.0
// The example links of a style's prompt (docs/spec/styles-site.md, Style page, Prompt).
import { expect, it } from 'vitest'
import { MAX_EXAMPLES, promptExamples } from '../src/lib/prompt-examples'
import type { TemplateCard } from '../src/lib/types'

const card = (id: string, category: string, at: number): TemplateCard => ({
  id,
  category,
  name: id,
  names: {},
  width: 100,
  height: 100,
  at,
})
const cards = [
  card('website-home', 'website', 0),
  card('website-b', 'website', 1),
  card('presentation-a', 'presentation', 2),
  card('presentation-b', 'presentation', 3),
  card('poster-a', 'poster', 4),
  card('invitation-a', 'invitation', 5),
  card('video-a', 'video', 6),
]
const templates = new Map(cards.map((c) => [c.id, c]))
const style = {
  pictures: [
    { theme: 'still' as const, name: 's--still.webp' },
    { theme: 'scene' as const, name: 's--scene.webp' },
  ],
  templates: cards.map((c) => c.id),
  hero: { kind: 'site' as const, id: 'website-home', langs: ['en'] },
}
const urls = {
  page: (id: string) => `https://preview0.gladoffice.com/en/${id}.html`,
  picture: (name: string) => `https://img0.gladoffice.com/${name}`,
  preview: (id: string) => `https://thumb0.gladoffice.com/${id}.webp`,
}

it("lists a style's live web page, pictures and previews, the chosen kind's first, within eight lines", () => {
  const ex = promptExamples(style, templates, urls)
  expect(ex.site[0]).toEqual({ kind: 'page', url: urls.page('website-home') })
  expect(ex.site[1]).toEqual({ kind: 'preview', url: urls.preview('website-b') })
  expect(ex.deck.slice(0, 2).map((e) => e.url)).toEqual([
    urls.preview('presentation-a'),
    urls.preview('presentation-b'),
  ])
  expect(ex.deck.some((e) => e.kind === 'page')).toBe(true)
  expect(ex.card[0]!.url).toBe(urls.preview('invitation-a'))
  expect(ex.video[0]!.url).toBe(urls.preview('video-a'))
  expect(ex.picture).toEqual([])
  expect(ex.any.slice(0, 3).map((e) => e.kind)).toEqual(['picture', 'picture', 'page'])
  // a mix: one of each category before a second of any
  expect(ex.any.slice(3, 7).map((e) => e.url)).toEqual(
    ['website-b', 'presentation-a', 'poster-a', 'invitation-a'].map(urls.preview),
  )
  for (const [kind, list] of Object.entries(ex)) {
    if (kind === 'picture') continue
    expect(list.length).toBeLessThanOrEqual(MAX_EXAMPLES)
    // the hero is the live page, never also a preview
    expect(list.filter((e) => e.url.includes('website-home'))).toHaveLength(1)
    for (const e of list) expect(e.url).toMatch(/^https:\/\/[a-z0-9]+\.gladoffice\.com\//)
  }
})

it('lists no live web page for a style without a website hero', () => {
  const ex = promptExamples({ ...style, hero: undefined }, templates, urls)
  expect(
    Object.values(ex)
      .flat()
      .some((e) => e.kind === 'page'),
  ).toBe(false)
})

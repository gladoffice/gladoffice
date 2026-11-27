// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { GroupElement, Page } from '../types'
import { createImage, createShape, createText } from '../utils/factory'
import { cleanPost, postsOf, taxonomiesOf } from './posts'
import { roleStyles } from './role-styles'

const page = (id: string, elements: Page['elements'], extra: Partial<Page> = {}): Page =>
  ({ id, background: '#ffffff', elements, ...extra }) as Page

const button = (): GroupElement =>
  ({
    id: 'btn',
    type: 'group',
    x: 0,
    y: 0,
    width: 160,
    height: 48,
    rotation: 0,
    opacity: 1,
    locked: false,
    autoLayout: { direction: 'row', gap: 0, padding: { l: 24, t: 12, r: 24, b: 12 } },
    children: [
      createShape({
        id: 'btn-bg',
        shapeId: 'pill',
        x: 0,
        y: 0,
        fill: '#112233',
        width: 160,
        height: 48,
        layout: { absolute: true },
      }),
      createText({ id: 'btn-label', role: 'cta', text: 'Book', x: 24, y: 12 }),
    ],
  }) as unknown as GroupElement

describe('roleStyles', () => {
  it('reads each role from the first inner page, the most common value winning', () => {
    const home = page('home', [createText({ role: 'body', fontSize: 30 })])
    const inner = page(
      'about',
      [
        createText({ role: 'body', fontSize: 18, color: '#222222' }),
        createText({ role: 'body', fontSize: 18, color: '#222222' }),
        createText({ role: 'body', fontSize: 16 }),
        createImage({ role: 'picture', radius: 12 }),
        button(),
      ],
      { background: '#fafaf5' },
    )
    const s = roleStyles({
      pages: [home, inner, page('contact', [createText({ role: 'heading', fontSize: 40 })])],
    })
    expect(s.text.body).toMatchObject({ fontSize: 18, color: '#222222' })
    expect(s.text.heading?.fontSize).toBe(40)
    expect(s.background).toBe('#fafaf5')
    expect(s.picture).toEqual({ radius: 12 })
    expect(s.button).toMatchObject({ fill: '#112233', radius: 9999, paddingX: 24, paddingY: 12 })
  })

  it('text roles read on the page background: a dark band is passed over', () => {
    const dark = { ...button(), id: 'dark' } // any group: its texts are light on its own ground
    dark.children = [
      createText({ role: 'body', color: '#dcd6c8', fontSize: 18 }),
      createText({ role: 'body', color: '#dcd6c8', fontSize: 18 }),
      createText({ role: 'heading', color: '#f3efe6', fontSize: 40 }),
    ]
    const light = page(
      'about',
      [dark, createText({ role: 'body', color: '#333333', fontSize: 18 })],
      {
        background: '#f3efe6',
      },
    )
    const s = roleStyles({ pages: [page('home', []), light] })
    expect(s.text.body?.color).toBe('#333333')
    // no heading reads on the ground: the template's ink that reads best
    expect(s.text.heading?.color).toBe('#000000')
  })

  it('a one-page template reads its home page', () => {
    const s = roleStyles({ pages: [page('home', [createText({ role: 'title', fontSize: 64 })])] })
    expect(s.text.title?.fontSize).toBe(64)
    expect(s.button).toBeUndefined()
  })
})

describe('posts', () => {
  it('cleanPost keeps well-formed metadata and needs a date', () => {
    expect(cleanPost({ date: '2026-11-27', tags: ['clay', ' clay ', 3], draft: 'no' })).toEqual({
      date: '2026-11-27',
      tags: ['clay'],
    })
    expect(cleanPost({ date: '27/11/2026' })).toBeUndefined()
    expect(cleanPost({ date: '2026-13-40' })).toBeUndefined()
  })

  it('the post collection is the article pages with post metadata, newest first, no drafts', () => {
    const doc = {
      pages: [
        page('home', []),
        page('a', [], {
          role: 'article',
          post: { date: '2026-01-02', category: 'News', tags: ['x'] },
        }),
        page('b', [], { role: 'article', post: { date: '2026-03-01', tags: ['y', 'x'] } }),
        page('c', [], { role: 'article', post: { date: '2026-04-01', draft: true } }),
        page('imprint', [], { role: 'article' }),
      ],
    }
    const posts = postsOf(doc)
    expect(posts.map((p) => p.id)).toEqual(['b', 'a'])
    expect(taxonomiesOf(posts)).toEqual({ categories: ['News'], tags: ['y', 'x'] })
  })
})

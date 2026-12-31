// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createDocument } from '../utils/factory'
import { applyDesignOps, describeDesign } from './design-ops'

describe('design semantics', () => {
  const site = () => ({ ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const })

  it('a page created via the design ops gets roles', () => {
    const result = applyDesignOps(site(), [
      { op: 'addPage', role: 'home' },
      {
        op: 'addElement',
        page: 1,
        element: {
          type: 'group',
          id: 'hero',
          role: 'section',
          section: 'hero',
          children: [{ type: 'text', id: 'title', text: 'Visit the coast' }],
        },
      },
      {
        op: 'addElement',
        page: 1,
        element: { type: 'image', id: 'photo', role: 'picture', alt: 'A boat in the harbour' },
      },
      { op: 'updateElement', id: 'title', set: { role: 'title' } },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(describeDesign(result.doc).pages[1]).toMatchObject({
      role: 'home',
      elements: [
        {
          id: 'hero',
          role: 'section',
          section: 'hero',
          children: [{ id: 'title', role: 'title' }],
        },
        { id: 'photo', role: 'picture', alt: 'A boat in the harbour' },
      ],
    })

    const invalid = [
      [{ op: 'updateElement', id: 'hero', set: { section: 'unknown' } }, /section.*Invalid/],
      [{ op: 'updateElement', id: 'title', set: { alt: 'Photo' } }, /text element takes no alt/],
      [{ op: 'updateElement', id: 'photo', set: { alt: 'x'.repeat(2001) } }, /alt.*2000/],
      [{ op: 'addPage', role: 'closing' }, /closing.*site.*home/],
      [
        { op: 'addElement', page: 1, element: { type: 'group', section: 'hero' } },
        /section.*role "section"/,
      ],
    ] as const
    for (const [op, error] of invalid) {
      expect(applyDesignOps(result.doc, [op])).toMatchObject({ failure: { error } })
    }

    const changed = applyDesignOps(result.doc, [
      { op: 'updateElement', id: 'hero', set: { section: 'intro' } },
      { op: 'updateElement', id: 'photo', set: { alt: '' } },
    ])
    if ('failure' in changed) throw new Error(changed.failure.error)
    expect(describeDesign(changed.doc).pages[1]!.elements).toMatchObject([
      { id: 'hero', section: 'intro' },
      { id: 'photo', alt: '' },
    ])
  })

  it('setPage changes the page role and sets or removes website post metadata', () => {
    const result = applyDesignOps(site(), [
      {
        op: 'setPage',
        page: 0,
        role: 'article',
        post: { date: '2026-11-27', author: '  Ana  Silva  ', tags: ['water', 'water'] },
      },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(describeDesign(result.doc).pages[0]).toMatchObject({
      role: 'article',
      post: { date: '2026-11-27', author: 'Ana Silva', tags: ['water'], slug: '' },
    })
    expect(
      applyDesignOps(result.doc, [{ op: 'setPage', page: 0, post: { date: 'Friday' } }]),
    ).toMatchObject({ failure: { error: /post.date.*YYYY-MM-DD/ } })
    expect(
      applyDesignOps({ ...site(), kind: 'app' }, [{ op: 'setPage', page: 0, post: null }]),
    ).toMatchObject({ failure: { error: /post.*website/ } })
    const slugAfter = (...posts: object[]) => {
      const applied = applyDesignOps(
        result.doc,
        posts.map((post) => ({ op: 'setPage', page: 0, post: { date: '2026-11-28', ...post } })),
      )
      if ('failure' in applied) throw new Error(applied.failure.error)
      return applied.doc.pages[0]!.post!.slug
    }
    expect(slugAfter({ slug: '面包' }, { author: 'Ana' })).toBe('面包')
    expect(
      applyDesignOps(result.doc, [
        { op: 'setPage', page: 0, post: { date: '2026-11-28', slug: 'a/b' } },
      ]),
    ).toMatchObject({ failure: { error: /post\.slug/ } })
    const cleared = applyDesignOps(result.doc, [{ op: 'setPage', page: 0, post: null }])
    if ('failure' in cleared) throw new Error(cleared.failure.error)
    expect(describeDesign(cleared.doc).pages[0]).not.toHaveProperty('post')
  })
})

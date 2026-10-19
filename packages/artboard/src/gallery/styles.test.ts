// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { TemplateMeta } from '../types'
import { styleChoices, withSearchTerm } from './styles'

const meta = (id: string, styles?: string[]) =>
  ({
    id,
    name: id,
    category: 'poster',
    tags: [],
    width: 1,
    height: 1,
    palette: [],
    styles,
  }) as TemplateMeta

describe('style menu', () => {
  it('lists the named styles in scope, most used first, then by name', () => {
    const index = [meta('a', ['doodle', 'collage']), meta('b', ['collage', 'zine']), meta('c')]
    const names = { doodle: 'Doodle', collage: 'Collage', zine: 'Zine' }
    expect(styleChoices(index, names)).toEqual([
      { id: 'collage', name: 'Collage', count: 2 },
      { id: 'doodle', name: 'Doodle', count: 1 },
      { id: 'zine', name: 'Zine', count: 1 },
    ])
    // a style without a name is left out
    expect(styleChoices(index, { zine: 'Zine' })).toEqual([{ id: 'zine', name: 'Zine', count: 1 }])
  })

  it('adds the picked name to the search text once', () => {
    expect(withSearchTerm('', 'Doodle')).toBe('Doodle')
    expect(withSearchTerm('birthday ', 'Doodle')).toBe('birthday Doodle')
    expect(withSearchTerm('birthday doodle', 'Doodle')).toBe('birthday doodle')
  })
})

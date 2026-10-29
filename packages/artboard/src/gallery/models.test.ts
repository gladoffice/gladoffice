// SPDX-License-Identifier: Apache-2.0
// The gallery's model filter (docs/spec/shell.md, Home › Templates › Gallery filters).
import { describe, expect, it } from 'vitest'
import type { TemplateMeta } from '../types'
import { authorChoices, isOldAuthor, withAuthors } from './models'

const meta = (id: string, author?: string) =>
  ({
    id,
    name: id,
    category: 'poster',
    tags: [],
    width: 1,
    height: 1,
    palette: [],
    author,
  }) as TemplateMeta
const index = [
  meta('a', 'Opus 4.8 max O'),
  meta('b', 'GPT 6 Astra xhigh'),
  meta('c', 'GPT 6 Astra xhigh'),
  meta('d'),
]

describe('the model filter', () => {
  it('the model filter keeps templates by any chosen author; none chosen keeps every template', () => {
    expect(withAuthors(index, [])).toBe(index)
    expect(withAuthors(index, ['GPT 6 Astra xhigh']).map((m) => m.id)).toEqual(['b', 'c'])
    expect(withAuthors(index, ['GPT 6 Astra xhigh', 'Opus 4.8 max O']).map((m) => m.id)).toEqual([
      'a',
      'b',
      'c',
    ])
  })

  it('lists the authors in scope newest first with counts, and keeps chosen ones at 0', () => {
    expect(authorChoices(index)).toEqual([
      { id: 'Opus 4.8 max O', name: 'Opus 4.8 max O', count: 1 },
      { id: 'GPT 6 Astra xhigh', name: 'GPT 6 Astra xhigh', count: 2 },
    ])
    expect(authorChoices(index.slice(1), ['Opus 4.8 max O']).map((c) => [c.id, c.count])).toEqual([
      ['Opus 4.8 max O', 0],
      ['GPT 6 Astra xhigh', 2],
    ])
  })

  it('an author that ends in " O" is old', () => {
    expect(isOldAuthor('Opus 4.8 max O')).toBe(true)
    expect(isOldAuthor('GPT 6 Astra xhigh')).toBe(false)
    expect(isOldAuthor('O')).toBe(false)
    expect(isOldAuthor('Opus 4.8 maxO')).toBe(false)
  })
})

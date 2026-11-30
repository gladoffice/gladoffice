// SPDX-License-Identifier: Apache-2.0
// The gallery's model filter (docs/spec/shell.md, Home › Templates › Gallery filters;
// docs/spec/author-names.md).
import { describe, expect, it } from 'vitest'
import type { TemplateMeta } from '../types'
import { authorChoices, chosenForEffort, modelOf, withAuthors } from './models'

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
  meta('a', 'Claude Fable 5.2 medium'),
  meta('b', 'GPT 6 Astra xhigh'),
  meta('c', 'GPT 6 Astra xhigh'),
  meta('d'),
  meta('e', 'Claude Fable 5.2 high'),
  meta('f', 'GPT 6 Astra high'),
]

describe('the model filter', () => {
  it('a model is its author without the effort', () => {
    expect(modelOf('Claude Fable 5.2 medium')).toBe('Claude Fable 5.2')
    expect(modelOf('GPT 6.1 Sol xhigh')).toBe('GPT 6.1 Sol')
    expect(modelOf('Claude Fable 5.2 high + Claude Opus 5.5 high')).toBe(
      'Claude Fable 5.2 + Claude Opus 5.5',
    )
    expect(modelOf('Dot')).toBe('Dot')
  })

  it('the model filter keeps templates by any chosen author; none chosen keeps every template', () => {
    expect(withAuthors(index, [])).toBe(index)
    expect(withAuthors(index, ['GPT 6 Astra xhigh']).map((m) => m.id)).toEqual(['b', 'c'])
    expect(
      withAuthors(index, ['GPT 6 Astra xhigh', 'Claude Fable 5.2 medium']).map((m) => m.id),
    ).toEqual(['a', 'b', 'c'])
  })

  it('a chosen model keeps every effort of it', () => {
    expect(withAuthors(index, ['Claude Fable 5.2']).map((m) => m.id)).toEqual(['a', 'e'])
    expect(withAuthors(index, ['GPT 6 Astra']).map((m) => m.id)).toEqual(['b', 'c', 'f'])
  })

  it('lists each model once with the count summed over its efforts', () => {
    expect(authorChoices(index)).toEqual([
      { id: 'GPT 6 Astra', name: 'GPT 6 Astra', count: 3 },
      { id: 'Claude Fable 5.2', name: 'Claude Fable 5.2', count: 2 },
    ])
  })

  it('the effort button lists the full authors', () => {
    expect(authorChoices(index, [], true).map((c) => [c.id, c.count])).toEqual([
      ['GPT 6 Astra xhigh', 2],
      ['GPT 6 Astra high', 1],
      ['Claude Fable 5.2 medium', 1],
      ['Claude Fable 5.2 high', 1],
    ])
  })

  it('lists the authors in scope newest first with counts, and keeps chosen ones at 0', () => {
    expect(
      authorChoices(index.slice(1, 3), ['Claude Fable 5.2'], false).map((c) => [c.id, c.count]),
    ).toEqual([
      ['GPT 6 Astra', 2],
      ['Claude Fable 5.2', 0],
    ])
  })

  it('turning the effort button keeps the choice', () => {
    expect(chosenForEffort(index, ['Claude Fable 5.2'], true)).toEqual([
      'Claude Fable 5.2 medium',
      'Claude Fable 5.2 high',
    ])
    expect(chosenForEffort(index, ['GPT 6 Astra xhigh', 'GPT 6 Astra high'], false)).toEqual([
      'GPT 6 Astra',
    ])
    // an author no template has any more keeps its id
    expect(chosenForEffort(index, ['Kimi K3'], true)).toEqual(['Kimi K3'])
  })
})

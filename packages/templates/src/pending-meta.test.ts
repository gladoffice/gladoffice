// SPDX-License-Identifier: MIT
// Templates committed English first (`EN: ` metadata) are listed until translated
// (template-semantics.md, Translations, Pending catalogue metadata).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  addPending,
  hasMetaPlaceholder,
  pendingMetaProblems,
  prunePending,
  readPendingMeta,
} from '../scripts/pending-meta.mjs'

const meta = (name: string, tags = ['a', 'b', 'c'], description = 'Une phrase.') => ({
  name,
  tags,
  description,
})
const tpl = (id: string, fr: object, zh: object = fr) => ({ id, i18n: { fr, zh } })
const english = (id: string) => tpl(id, meta('EN: Craft weekend', ['EN: banner', 'b', 'c']))
const french = (id: string) => tpl(id, meta('Week-end artisanal'), meta('手作周末'))

describe('pending catalogue metadata', () => {
  it('finds an EN: placeholder in a name, a description or a tag of any i18n language', () => {
    expect(hasMetaPlaceholder(french('x'))).toBe(false)
    expect(hasMetaPlaceholder(tpl('x', meta('Nom'), meta('名字', ['a', 'EN: b', 'c'])))).toBe(true)
    expect(hasMetaPlaceholder(tpl('x', meta('Nom', ['a', 'b', 'c'], 'EN: A banner.')))).toBe(true)
    expect(hasMetaPlaceholder({ id: 'x' })).toBe(false)
  })

  it('rejects an EN: placeholder in a template not listed as pending', () => {
    const problems = pendingMetaProblems([english('banner-a'), french('banner-b')], [])
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(/banner-a/)
    expect(problems[0]).toMatch(/pending-meta\.mjs add banner-a/)
    expect(pendingMetaProblems([english('banner-a')], ['banner-a'])).toEqual([])
  })

  it('rejects a pending-meta entry whose template has no placeholder left', () => {
    const problems = pendingMetaProblems([french('banner-b')], ['banner-b'])
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(/banner-b/)
    expect(problems[0]).toMatch(/pending-meta\.mjs prune/)
  })

  it('rejects a pending-meta entry with no template on a full run, and an unsorted list', () => {
    expect(pendingMetaProblems([], ['gone'], { full: true })[0]).toMatch(/gone/)
    // a run over some templates only says nothing about the ids it did not read
    expect(pendingMetaProblems([], ['gone'])).toEqual([])
    const both = [english('a'), english('b')]
    expect(pendingMetaProblems(both, ['b', 'a']).join()).toMatch(/sorted/)
    expect(pendingMetaProblems(both, ['a', 'a', 'b']).join()).toMatch(/sorted/)
  })

  it('adds ids sorted and once, and prunes only the translated ones', () => {
    expect(addPending(['c', 'a'], ['b', 'a'])).toEqual(['a', 'b', 'c'])
    const read = (id: string) => (id === 'a' ? english('a') : id === 'b' ? french('b') : null)
    expect(prunePending(['a', 'b', 'gone'], read)).toEqual(['a'])
  })

  it('the pending-meta list names exactly the templates with EN: placeholders', () => {
    const dir = join(import.meta.dirname, '..', 'templates')
    const templates = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
    expect(pendingMetaProblems(templates, readPendingMeta(), { full: true })).toEqual([])
  })
})

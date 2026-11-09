// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { similarSubjects, subjectOf, subjectsNamed, type SubjectData } from '../src/picker'
import { readJson } from '../tools/lib/data'

const data = readJson<SubjectData>('data/subjects.json')

describe('picture subjects', () => {
  it('has two levels with unique ids', () => {
    const ids = data.groups.flatMap((g) => g.subjects.map((s) => s.id))
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.length).toBeGreaterThanOrEqual(55)
    expect(ids.every((id) => /^[a-z-]+\/[a-z-]+$/.test(id))).toBe(true)
  })

  it('maps a Subject sentence or a description by its words', () => {
    expect(subjectOf('Subject: a bowl of Thai tom yum soup with shrimp', data)).toBe('food/dishes')
    expect(subjectOf('One graceful apricot blossom branch with yellow flowers', data)).toBe(
      'nature/flowers',
    )
    expect(subjectOf('a friendly rescue dog and a tabby cat on a step', data)).toBe('animals/pets')
    expect(
      subjectOf('Blank admission tickets and folded invitation envelopes', data),
    ).not.toBeNull()
    expect(subjectOf('', data)).toBeNull()
    expect(subjectOf('zzz qqq', data)).toBeNull()
  })

  it('finds the subjects a text names in any language', () => {
    // a whole name, a longer word of a name, a name inside a longer CJK phrase
    expect(subjectsNamed('宠物', data)).toEqual(['animals/pets'])
    expect(subjectsNamed('Fleurs de printemps', data)).toContain('nature/flowers')
    expect(subjectsNamed('一张山水画', data)).toContain('nature/mountains-water')
    expect(subjectsNamed('Berge im Winter', data)).toContain('nature/mountains-water')
    expect(subjectsNamed('', data)).toEqual([])
    expect(subjectsNamed('zzz qqq', data)).toEqual([])
  })

  it('finds the similar subjects in the same group', () => {
    const like = similarSubjects('food/dishes', data)
    expect(like.length).toBeGreaterThan(2)
    expect(like.every((id) => id.startsWith('food/') && id !== 'food/dishes')).toBe(true)
    expect(similarSubjects('no/such', data)).toEqual([])
  })
})

describe('picture subjects data', () => {
  it('gives every picture of the template manifest one known subject', () => {
    const ids = new Set(data.groups.flatMap((g) => g.subjects.map((s) => s.id)))
    const assets = readJson<{ assets: Record<string, unknown> }>(
      '../templates/assets/manifest.json',
    ).assets
    const labels = readJson<Record<string, string>>('data/picture-subjects.json')
    expect(Object.keys(assets).filter((n) => !ids.has(labels[n] ?? ''))).toEqual([])
    expect(labels['ukiyo-e--person.webp'] ?? labels['ukiyo-e--still.webp']).toBeTruthy()
    expect(labels['ukiyo-e--still.webp']).toBe('home/still-life')
    // a cut-out shows what its source shows (sources outside the manifest, such as src/ originals, have no label)
    const derived = Object.entries(assets as Record<string, { derivedFrom?: string }>).filter(
      ([, a]) => a.derivedFrom && a.derivedFrom in assets,
    )
    for (const [name, a] of derived) expect(labels[name], name).toBe(labels[a.derivedFrom!])
  })

  it('names every subject in the interface languages', () => {
    for (const g of data.groups)
      for (const n of [g.name, ...g.subjects.map((s) => s.name)])
        expect(Object.keys(n).length, n.en).toBeGreaterThanOrEqual(20)
  })
})

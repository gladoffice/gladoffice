// SPDX-License-Identifier: MIT
// Template uses (docs/spec/template-semantics.md, Uses): the vocabulary and the labelling tool.
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readUseGroups, readUseNames, readUses } from '../scripts/use-names.mjs'
import { usesProblems } from '../scripts/validate-core.mjs'
import { labelInput, labelProblems, setIdsText, setUsesText } from '../tools/uses-core.mjs'

interface Use {
  id: string
  group: string
  en: string
  zh: string
  definition: string
}

// the lexicon's languages: those of the occasion names, which cover all of them
const LEXICON = readdirSync(new URL('../occasions/i18n', import.meta.url))
  .map((f) => f.replace(/\.json$/, ''))
  .sort()

describe('uses (template-semantics.md, Uses)', () => {
  const rows = readUses() as Use[]
  const groups = readUseGroups() as { id: string; name: Record<string, string> }[]

  it('every use case has a group of the style taxonomy, a definition and names in every lexicon language', () => {
    expect(groups).toHaveLength(15)
    // sports is a group of its own (owner, 2026-11-02); gyms and workout plans moved there
    const groupOf = new Map(rows.map((r) => [r.id, r.group]))
    for (const id of ['sports-club', 'match-fixtures', 'race-event', 'gym-fitness', 'workout-plan'])
      expect(groupOf.get(id), id).toBe('sports')
    // greeting someone for a holiday is a use, the day stays an occasion; memes are personal posts (owner, 2026-11-02)
    expect(groupOf.get('holiday-greetings')).toBe('festival-holiday')
    expect(groupOf.get('fun-and-memes')).toBe('personal')
    const groupIds = new Set(groups.map((g) => g.id))
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length)
    expect(rows.length).toBeGreaterThan(250)
    for (const r of rows) {
      expect(r.id, r.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(groupIds.has(r.id), `${r.id} is a group id`).toBe(false)
      expect(groupIds.has(r.group), r.id).toBe(true)
      expect(r.en.length, r.id).toBeGreaterThan(1)
      expect(r.zh.length, r.id).toBeGreaterThan(0)
      expect(r.definition, r.id).toMatch(/\.$/)
    }
    // every group has use cases, named in every interface language but zh-TW's source
    for (const g of groups) {
      expect(
        rows.some((r) => r.group === g.id),
        g.id,
      ).toBe(true)
      expect(g.name.en && g.name.zh && g.name['zh-TW'], g.id).toBeTruthy()
    }
    const names = readUseNames()
    for (const lang of [...LEXICON, 'zh-TW']) {
      const table = names[lang] ?? {}
      const missing = rows.filter((r) => !table[r.id]?.[0])
      expect(
        missing.map((r) => r.id),
        lang,
      ).toEqual([])
      // names are unique within a language: a chip names one use case
      const labels = rows.map((r) => table[r.id]![0]!.toLowerCase())
      expect(new Set(labels).size, lang).toBe(labels.length)
    }
  })

  // the review of 2026-11-04 (owner): a merged id leaves the vocabulary and its templates
  const MERGES: [string[], string][] = [
    [['kids-birthday-party'], 'birthday-party'],
    [['artist-portfolio'], 'personal-portfolio'],
    [['tech-startup', 'corporate-website'], 'company-profile'],
  ]
  const catalogue = new URL('./catalog/', import.meta.url)
  const carried = new Set(
    readdirSync(catalogue)
      .filter((f) => /^[a-z-]+\.json$/.test(f))
      .flatMap((f) =>
        (JSON.parse(readFileSync(new URL(f, catalogue), 'utf8')) as { uses?: string[] }[]).flatMap(
          (t) => t.uses ?? [],
        ),
      ),
  )
  it.each(MERGES)('merged use cases are gone and the validator rejects them: %s', (gone, into) => {
    const known = new Set(rows.map((r) => r.id))
    expect(known.has(into), into).toBe(true)
    expect(carried.has(into), into).toBe(true)
    for (const id of gone) {
      expect(known.has(id), id).toBe(false)
      expect(carried.has(id), `a template still carries ${id}`).toBe(false)
      expect(usesProblems([id], known)).toEqual([
        `unknown use "${id}": use an id from uses/uses.json`,
      ])
    }
  })

  it("writes uses after the last of occasions, looks and styles in the file's own formatting", () => {
    const multi =
      '{\n  "id": "a",\n  "styles": [\n    "woodcut"\n  ],\n  "looks": [\n    "full-bleed"\n  ],\n  "width": 10\n}\n'
    expect(setUsesText(multi, ['cafe', 'bakery'])).toBe(
      '{\n  "id": "a",\n  "styles": [\n    "woodcut"\n  ],\n  "looks": [\n    "full-bleed"\n  ],\n  "uses": [\n    "cafe",\n    "bakery"\n  ],\n  "width": 10\n}\n',
    )
    const inline = '{"id":"a","styles":["woodcut"],"occasions":["christmas"],"i18n":{}}'
    expect(setUsesText(inline, [])).toBe(
      '{"id":"a","styles":["woodcut"],"occasions":["christmas"],"uses":[],"i18n":{}}',
    )
    // last member
    expect(setUsesText('{"id": "a", "styles": ["x"]}', ['cafe'])).toBe(
      '{"id": "a", "styles": ["x"], "uses": ["cafe"]}',
    )
    // an existing value is replaced in place; the same value changes nothing
    const has = '{"id":"a","uses":["cafe"],"styles":["x"]}'
    expect(setUsesText(has, ['bakery'])).toBe('{"id":"a","uses":["bakery"],"styles":["x"]}')
    expect(setUsesText(has, ['cafe'])).toBe(has)
    // another list goes to its own place in the order, and uses after it
    const film = setIdsText(inline, 'motions', ['line-draw'])
    expect(film).toBe(
      '{"id":"a","styles":["woodcut"],"motions":["line-draw"],"occasions":["christmas"],"i18n":{}}',
    )
  })

  it('a relabelling shard sees the uses a template carries now', () => {
    const t = { id: 'a', category: 'poster', name: 'Cup final', tags: ['football'] }
    expect(labelInput(t)).toEqual({ id: 'a', c: 'poster', n: 'Cup final', d: '', t: ['football'] })
    expect(labelInput({ ...t, uses: ['concert-gig'] }).x).toEqual(['concert-gig'])
  })

  it('apply rejects unknown templates and ids and more than three uses', () => {
    const ids = new Set(['t1', 't2'])
    const known = new Set(['cafe', 'bakery', 'resume', 'recipe'])
    expect(
      labelProblems(
        [
          { id: 't1', u: ['cafe'] },
          { id: 't2', uses: [] },
        ],
        ids,
        known,
      ),
    ).toEqual([])
    expect(
      labelProblems(
        [
          { id: 't3', u: [] },
          { id: 't1', u: ['tea'] },
          { id: 't1', u: ['cafe', 'bakery', 'resume', 'recipe'] },
          { id: 't2', u: ['cafe', 'cafe'] },
        ],
        ids,
        known,
      ),
    ).toEqual([
      'unknown template "t3"',
      '"t1": unknown use "tea"',
      '"t1" is labelled twice',
      '"t1": 0-3 use ids expected',
      '"t2": a use is repeated',
    ])
  })
})

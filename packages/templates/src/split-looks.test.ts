// SPDX-License-Identifier: MIT
// Splitting a template's looks out of its styles (template-semantics.md, Styles and looks).
import { describe, expect, it } from 'vitest'
import { lookVocabulary, splitIds, splitTemplateText } from '../tools/split-looks-core.mjs'
import { readFileSync } from 'node:fs'
import { readLookNames, readLooks, splitRules } from '../scripts/style-names.mjs'

// a few entries in the format of packages/stylepick/data/template-id-map.json
const MAP = {
  'editorial-layout': { kind: 'look' },
  'full-bleed': { kind: 'look' },
  'still-life': { kind: 'look' },
  linocut: { kind: 'alias', to: 'woodcut' },
  'relief-print': { kind: 'alias', to: 'woodcut' },
  'folk-art': { kind: 'style' },
} as const

describe('splitting looks out of styles', () => {
  it('splits looks out of styles and maps aliases, keeping the order and no duplicates', () => {
    expect(splitIds(['linocut', 'full-bleed', 'folk-art', 'still-life'], MAP)).toEqual({
      styles: ['woodcut', 'folk-art'],
      looks: ['full-bleed', 'still-life'],
    })
    // an alias whose target is already there collapses to one id
    expect(splitIds(['woodcut', 'linocut', 'relief-print'], MAP)).toEqual({
      styles: ['woodcut'],
      looks: [],
    })
    // an old spelling (styles/aliases.json) is resolved first
    expect(
      splitIds(['bold-typography', 'ink-wash'], MAP, { 'bold-typography': 'editorial-layout' }),
    ).toEqual({ styles: ['ink-wash'], looks: ['editorial-layout'] })
    // looks already there are kept, first
    expect(splitIds(['still-life'], MAP, {}, ['full-bleed'])).toEqual({
      styles: [],
      looks: ['full-bleed', 'still-life'],
    })
  })

  it('rewrites only the styles and looks members of a template file', () => {
    const text =
      '{\n  "id": "a",\n  "tags": [\n    "x"\n  ],\n  "styles": [\n    "linocut",\n    "full-bleed"\n  ],\n  "width": 10\n}\n'
    const out = splitTemplateText(text, MAP)
    expect(out).toBe(
      '{\n  "id": "a",\n  "tags": [\n    "x"\n  ],\n  "styles": [\n    "woodcut"\n  ],\n  "looks": [\n    "full-bleed"\n  ],\n  "width": 10\n}\n',
    )
    // nothing to split: the same text
    expect(splitTemplateText(out, MAP)).toBe(out)
    // only looks: `styles` goes, `looks` takes its place
    expect(splitTemplateText('{"id":"a","styles":["still-life"],"w":1}', MAP)).toBe(
      '{"id":"a","looks":["still-life"],"w":1}',
    )
    // last member, inline
    expect(splitTemplateText('{"id":"a", "styles":["folk-art", "full-bleed"]}', MAP)).toBe(
      '{"id":"a", "styles":["folk-art"], "looks":["full-bleed"]}',
    )
    // a template without styles is left alone
    expect(splitTemplateText('{"id":"a"}', MAP)).toBe('{"id":"a"}')
  })

  it('copies the look names from the shared vocabulary', () => {
    const rows = [
      { id: 'woodcut', group: 'printmaking', en: 'Woodcut', zh: '木刻', byeskills: true },
      { id: 'full-bleed', group: 'layout', en: 'Full-bleed', zh: '满版' },
      { id: 'still-life', group: 'visual', en: 'Still life', zh: '静物' },
    ]
    const names = {
      fr: { woodcut: ['Gravure sur bois'], 'full-bleed': ['Pleine page', 'fond perdu'] },
    }
    expect(() => lookVocabulary(MAP, rows, names)).toThrow(/editorial-layout/)
    rows.push({ id: 'editorial-layout', group: 'layout', en: 'Editorial layout', zh: '杂志版式' })
    expect(lookVocabulary(MAP, rows, names)).toEqual({
      rows: [
        { id: 'editorial-layout', group: 'layout', en: 'Editorial layout', zh: '杂志版式' },
        { id: 'full-bleed', group: 'layout', en: 'Full-bleed', zh: '满版' },
        { id: 'still-life', group: 'visual', en: 'Still life', zh: '静物' },
      ],
      names: { fr: { 'full-bleed': ['Pleine page', 'fond perdu'] } },
    })
  })

  it("splits a delivery's styles with the repository's map and looks", () => {
    // what the import's looks step does to a template Dot wrote with the old styles
    const { map, aliases } = splitRules()
    const text = '{"id":"a","styles":["linocut","editorial-layout","gouache-flat"],"w":1}'
    expect(JSON.parse(splitTemplateText(text, map, aliases))).toEqual({
      id: 'a',
      styles: ['woodcut', 'gouache-flat'],
      looks: ['editorial-layout'],
      w: 1,
    })
  })

  it("the look vocabulary agrees with stylepick's look labels", () => {
    // looks/ is the templates' own copy; stylepick's data/look-labels.json the source
    const labels = JSON.parse(
      readFileSync(new URL('../../stylepick/data/look-labels.json', import.meta.url), 'utf8'),
    ) as Record<string, Record<string, string | string[]>>
    const rows = readLooks() as { id: string; en: string }[]
    const names = readLookNames() as Record<string, Record<string, string[]>>
    expect(rows.map((r) => r.id).sort()).toEqual(Object.keys(labels).sort())
    for (const row of rows)
      for (const [lang, terms] of Object.entries(labels[row.id]!))
        // a string is the label alone (en, zh); a list the label and the search terms
        if (typeof terms === 'string')
          expect(names[lang]?.[row.id]?.[0], `${lang} ${row.id}`).toBe(terms)
        else expect(new Set(names[lang]?.[row.id]), `${lang} ${row.id}`).toEqual(new Set(terms))
  })
})

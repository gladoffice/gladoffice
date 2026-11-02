// SPDX-License-Identifier: Apache-2.0
// Start blank in this style (docs/spec/styles-site.md, Style page): the formats and their order.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { FORMATS, FORMATS_BY_USE, formatsFor, startBlankLink } from '../src/lib/formats'
import { formatStrings } from '../src/lib/strings'
import en from '../src/i18n/en'

it("a style's formats come in the order its uses need them, the app's order for ties", () => {
  // every use ranks every format once
  for (const [use, list] of Object.entries(FORMATS_BY_USE))
    expect([...list].sort(), use).toEqual([...FORMATS].sort())
  // the uses of stylepick's taxonomy, all of them
  const taxonomy = JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../../packages/stylepick/data/taxonomy.json'),
      'utf8',
    ),
  ) as { uses: { id: string }[] }
  expect(Object.keys(FORMATS_BY_USE).sort()).toEqual(taxonomy.uses.map((u) => u.id).sort())
  // no uses (or unknown ones): the app's order
  expect(formatsFor([])).toEqual(FORMATS)
  expect(formatsFor(['nope'])).toEqual(FORMATS)
  // one use: its own order
  expect(formatsFor(['technology'])).toEqual(FORMATS_BY_USE.technology)
  // the first use counts most
  expect(formatsFor(['technology', 'business']).slice(0, 2)).toEqual(['website', 'presentation'])
  expect(formatsFor(['business', 'technology']).slice(0, 2)).toEqual(['presentation', 'website'])
  expect(new Set(formatsFor(['sports', 'children', 'food-drink'])).size).toBe(FORMATS.length)
})

it('a format links the app with the format, the style and the page language', () => {
  expect(startBlankLink('poster', 'art-deco', 'fr')).toBe(
    '/new?format=poster&style=art-deco&lang=fr',
  )
  for (const id of FORMATS) {
    const { label, named } = formatStrings(en, id)
    expect(label, id).toBeTruthy()
    expect(named, id).toMatch(/^Start a new .+ in \{style\} in GladOffice$/)
  }
})

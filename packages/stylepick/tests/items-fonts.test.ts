// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import { checkFonts } from '../tools/items/check-fonts'
import { readJson } from '../tools/lib/data'

const run = (values: unknown) => {
  const errors: string[] = []
  checkFonts(values, (m) => errors.push(m))
  return errors
}
const sc = {
  heading: { family: 'Noto Serif SC', weight: 700 },
  body: { family: 'Noto Sans SC', weight: 400 },
}
// every script is required: take a shipped pairing's, with zh-Hans as above
const shipped =
  readJson<{ values: { scripts: Record<string, unknown> } }[]>('data/items/fonts.json')[0]!
const good = {
  heading: { family: 'Playfair Display', weight: 700 },
  body: { family: 'Inter', weight: 400 },
  scripts: { ...shipped.values.scripts, 'zh-Hans': sc },
}

describe('font pairing checks', () => {
  test('accepts a pairing whose families, weights and subsets exist', () => {
    expect(run(good)).toEqual([])
  })

  test('rejects a family missing from the catalogue', () => {
    expect(run({ ...good, body: { family: 'Comic Nope', weight: 400 } })).toEqual([
      'body: Comic Nope is not in the font catalogue',
    ])
  })

  test('rejects a weight the family lacks', () => {
    expect(run({ ...good, heading: { family: 'Playfair Display', weight: 100 } })).toEqual([
      'heading: Playfair Display has no weight 100',
    ])
  })

  test('rejects a script face whose family lacks that subset', () => {
    const scripts = { greek: { heading: good.heading, body: good.body } }
    expect(run({ ...good, scripts })).toContain(
      'scripts.greek.heading: Playfair Display has no greek subset',
    )
  })

  test('CJK faces need a CJK style class', () => {
    const scripts = {
      ja: { heading: { family: 'Inter', weight: 700 }, body: { family: 'Inter', weight: 400 } },
    }
    expect(run({ ...good, scripts })).toContain('scripts.ja.heading: Inter has no CJK style class')
  })

  test('heading and body differ in family or weight', () => {
    expect(run({ ...good, body: { family: 'Playfair Display', weight: 700 } })).toContain(
      'heading and body are the same face',
    )
  })
})

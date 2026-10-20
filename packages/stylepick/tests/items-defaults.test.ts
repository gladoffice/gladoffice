// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import { scoreOption } from '../src/items/score'
import { ITEMS, type Item, type ItemOption } from '../src/items/types'
import { buildDefaults } from '../tools/items/build-defaults'
import { ROOT, readJson } from '../tools/lib/data'
import { loadItem } from '../tools/lib/items'

const styles = readJson<{ id: string }[]>('data/styles.json')
const defaults = readJson<Record<string, Partial<Record<Item, string[]>>>>('data/defaults.json')
const present = ITEMS.filter((item) => loadItem(item, ROOT))

describe('style defaults', () => {
  test('every style has three to six options for every library that exists', () => {
    const bad: string[] = []
    for (const s of styles)
      for (const item of present) {
        const n = defaults[s.id]?.[item]?.length ?? 0
        if (n < 3 || n > 6) bad.push(`${s.id} ${item}: ${n}`)
      }
    expect(bad).toEqual([])
  })

  test('every option is a default or an alternative of at least one style', () => {
    const unused: string[] = []
    for (const item of present) {
      const used = new Set(Object.values(defaults).flatMap((d) => d[item] ?? []))
      for (const o of loadItem<unknown>(item, ROOT)!)
        if (!used.has(o.id)) unused.push(`${item} ${o.id}`)
    }
    expect(unused).toEqual([])
  })

  test('building twice gives the same result', () => {
    expect(JSON.stringify(buildDefaults(ROOT))).toBe(JSON.stringify(buildDefaults(ROOT)))
    expect(buildDefaults(ROOT)).toEqual(defaults)
  })

  test("a style's own colours are among its colour choices", () => {
    expect(defaults['ukiyo-e']?.colour).toContain('from-style:ukiyo-e')
  })

  test('scores follow temperament and category', () => {
    const style = {
      temperament: { luminance: 2, nature: -2 },
      category: 'painting/east-asian-painting',
    }
    const fits: ItemOption<unknown> = {
      id: 'a',
      name: {},
      suits: {
        temperament: { luminance: 1, nature: -1 },
        categories: ['painting/east-asian-painting'],
      },
      values: {},
    }
    const clashes: ItemOption<unknown> = {
      id: 'b',
      name: {},
      suits: { temperament: { luminance: -2, nature: 2 } },
      values: {},
    }
    expect(scoreOption(fits, style)).toBeGreaterThan(scoreOption(clashes, style))
  })

  test('no option is the default of more than a quarter of the styles', () => {
    const crowded: string[] = []
    for (const item of present) {
      const counts = new Map<string, number>()
      for (const d of Object.values(defaults)) {
        const first = d[item]?.[0]
        if (first) counts.set(first, (counts.get(first) ?? 0) + 1)
      }
      for (const [id, n] of counts) if (n > styles.length / 4) crowded.push(`${item} ${id}: ${n}`)
    }
    expect(crowded).toEqual([])
  })
})

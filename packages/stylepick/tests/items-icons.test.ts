// SPDX-License-Identifier: Apache-2.0
import { icons } from '@phosphor-icons/core'
import * as lucide from 'lucide'
import { describe, expect, test } from 'vitest'
import type { ItemOption } from '../src/items/types'
import { readJson } from '../tools/lib/data'
import { fold } from '../tools/items/build-icon-names'
import { checkIcons } from '../tools/lib/item-checks'

const names = readJson<{
  lucideToPhosphor: Record<string, string>
  phosphorToLucide: Record<string, string>
}>('data/items/icon-names.json')
const phosphor = new Set<string>(icons.map((i) => i.name))
// keys are Lucide names and aliases folded as the editor looks them up (lower case, no separators)
const lucideNames = new Set(
  Object.keys(lucide)
    .filter((k) => /^[A-Z]/.test(k) && Array.isArray((lucide as Record<string, unknown>)[k]))
    .map(fold),
)

describe('icon styles', () => {
  test('the name map points from real Lucide names to real Phosphor names', () => {
    const bad = Object.entries(names.lucideToPhosphor).filter(
      ([l, p]) => !lucideNames.has(l) || !phosphor.has(p),
    )
    expect(bad).toEqual([])
    expect(Object.keys(names.lucideToPhosphor).length).toBeGreaterThan(550)
  })

  test('the reverse map leads back to a Lucide icon that maps to the same Phosphor icon', () => {
    for (const [p, l] of Object.entries(names.phosphorToLucide))
      expect(names.lucideToPhosphor[fold(l)], p).toBe(p)
  })

  test('common icons are matched', () => {
    expect(names.lucideToPhosphor).toMatchObject({
      search: 'magnifying-glass',
      house: 'house',
      mail: 'envelope-simple',
      settings: 'gear',
      chevronright: 'caret-right',
      zap: 'lightning',
    })
  })

  test('ten icon options that pass the checker', () => {
    const options = readJson<ItemOption<unknown>[]>('data/items/icons.json')
    expect(options).toHaveLength(10)
    const bad: string[] = []
    for (const o of options) checkIcons(o.values, (m) => bad.push(`${o.id}: ${m}`))
    expect(bad).toEqual([])
  })

  test('the checker rejects an unknown weight and a stroke width on Phosphor', () => {
    const bad: string[] = []
    checkIcons({ library: 'phosphor', weight: 'heavy', strokeWidth: 2, role: 'text' }, (m) =>
      bad.push(m),
    )
    expect(bad).toEqual(['unknown weight heavy', 'strokeWidth is for Lucide only'])
  })
})

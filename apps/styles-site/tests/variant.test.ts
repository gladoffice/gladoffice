// SPDX-License-Identifier: Apache-2.0
// Compositions (docs/spec/styles-site.md, Compositions).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { STYLEPICK } from '../src/lib/paths.mjs'
import { VARIANTS, isLoud, variantOf } from '../src/lib/variant'

it('each family maps to a composition and loud styles take the louder arrangement', () => {
  const taxonomy = JSON.parse(readFileSync(join(STYLEPICK, 'data', 'taxonomy.json'), 'utf8')) as {
    categories: { id: string }[]
  }
  const used = new Set(taxonomy.categories.map((c) => variantOf(c.id, {})))
  for (const variant of used) expect(VARIANTS).toContain(variant)
  // every composition is reachable from some family or temperament
  used.add(variantOf('graphic-design', { nature: -2, era: 2 }))
  expect([...used].sort()).toEqual([...VARIANTS].sort())
  expect(variantOf('painting', { intensity: -2, boldness: -1 })).toBe('editorial')
  expect(isLoud({ boldness: 2 })).toBe(true)
  expect(isLoud({ intensity: 1 })).toBe(true)
  expect(isLoud({}, 5)).toBe(true)
  expect(isLoud({ boldness: -1, intensity: 0 }, 2)).toBe(false)
})

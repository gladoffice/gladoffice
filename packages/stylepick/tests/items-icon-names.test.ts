// SPDX-License-Identifier: Apache-2.0
// The Lucide ↔ Phosphor map (step-2 review M2, M3).
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { icons } from '@phosphor-icons/core'
import { describe, expect, it } from 'vitest'
import { buildIconNames } from '../tools/items/build-icon-names'

const lucideFiles = new Set(
  readdirSync(join(import.meta.dirname, '../../../node_modules/lucide/dist/esm/icons'))
    .filter((f) => f.endsWith('.mjs'))
    .map((f) => f.slice(0, -4)),
)
const phosphor = new Set<string>(icons.map((i) => i.name))
const { lucideToPhosphor } = buildIconNames()

describe('icon names', () => {
  it('key Lucide names folded as the editor looks them up, aliases included', () => {
    const folded = new Set([...lucideFiles].map((f) => f.replace(/-/g, '')))
    expect(Object.keys(lucideToPhosphor).every((k) => !/[-A-Z\s]/.test(k))).toBe(true)
    expect(lucideToPhosphor.home).toBe(lucideToPhosphor.house)
    expect([...folded].filter((f) => lucideToPhosphor[f]).length).toBeGreaterThan(500)
  })

  it('keep a name both libraries share, except the simple variants chosen on purpose', () => {
    for (const name of ['shopping-bag', 'building', 'hard-drive'])
      if (phosphor.has(name) && lucideFiles.has(name))
        expect(lucideToPhosphor[name.replace(/-/g, '')]).toBe(name)
    expect(lucideToPhosphor.download).toBe('download-simple')
  })
})

// SPDX-License-Identifier: Apache-2.0
// The 3D editor's strings (docs/spec/scene3d.md, The editor › Strings; docs/spec/i18n.md).
import { describe, expect, it } from 'vitest'
import { en } from '../src/i18n'

const locales = import.meta.glob<{ default: Record<string, string> }>([
  '../src/locales/*.ts',
  '!../src/locales/en.ts',
])
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

/** the editor's own source, without its dictionaries */
const sources = Object.values(
  import.meta.glob<string>(['../src/**/*.{ts,svelte}', '!../src/locales/**'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
)

describe('strings', () => {
  it('every string has a key in every language', async () => {
    // every key the editor asks for is in the English source
    const used = new Set(
      sources.flatMap((code) => [...code.matchAll(/\bt\('(\w+)'/g)].map((m) => m[1]!)),
    )
    expect(used.size).toBeGreaterThan(50)
    for (const key of used) expect(en, key).toHaveProperty(key)
    for (const value of Object.values(en)) expect(value.trim()).not.toBe('')
    // each translation has every English key with the same placeholders, and no other
    for (const [path, load] of Object.entries(locales)) {
      const table = (await load()).default
      expect(Object.keys(table).sort(), path).toEqual(Object.keys(en).sort())
      for (const [key, value] of Object.entries(en))
        expect(placeholders(table[key]!), `${path} ${key}`).toEqual(placeholders(value))
    }
  })
})

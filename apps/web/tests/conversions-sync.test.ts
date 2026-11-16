// SPDX-License-Identifier: Apache-2.0
// The conversion table stays the registry's and the editors' (docs/spec/conversions.md, 10.1):
// `bun run gen:conversions` writes it again after a change to either.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { conversions } from '@gladoffice/platform/conversions'
import { kindRegistry, type KindEntry } from '../src/shell-registry'
import { en } from '../src/i18n/en'

const registry = kindRegistry as Record<string, KindEntry>

describe('the conversion table', () => {
  it('the conversion table matches the shell registry', () => {
    expect(conversions.map((entry) => entry.kind)).toEqual(Object.keys(registry))
    for (const entry of conversions) {
      expect(entry.opens, entry.kind).toEqual(registry[entry.kind]!.extensions)
      expect(entry.feature, entry.kind).toBe(registry[entry.kind]!.feature)
    }
  })

  it("the conversion table matches every editor's Save As and Export lists", async () => {
    const checkedIn = readFileSync(
      new URL('../../../packages/platform/src/conversions.json', import.meta.url),
      'utf8',
    )
    // imported by a computed path, so the web typecheck does not walk every editor it reads
    const generator = fileURLToPath(new URL('../../../tools/gen-conversions.ts', import.meta.url))
    const { conversionsJson } = (await import(/* @vite-ignore */ generator)) as {
      conversionsJson(): Promise<string>
    }
    // run `bun run gen:conversions` when this fails
    expect(checkedIn).toBe(await conversionsJson())
  })

  it('every target extension has a Save as type label', () => {
    const missing = conversions.flatMap(({ kind, targets }) =>
      targets
        .filter(({ id }) => !(`saveFormat_${kind}_${id}` in en) && !(`saveFormat_${id}` in en))
        .map(({ id }) => `${kind}:${id}`),
    )
    expect(missing).toEqual([])
  })
})

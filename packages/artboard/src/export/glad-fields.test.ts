// SPDX-License-Identifier: Apache-2.0
// glad-fields.ts is current (docs/spec/editors/design.md, The .glad file, Strict fields).
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { COMMON_ELEMENT_FIELDS, DOC_FIELDS, ELEMENT_FIELDS, PAGE_FIELDS } from './glad-fields'
import { NESTED_FIELDS } from './glad-nested-fields'
import { GLAD_ELEMENT_TYPES } from './glad-schema'

describe('.glad strict fields', () => {
  it("glad-fields.ts is generated from the model's types", async () => {
    // imported by a computed path, so the typecheck does not walk the generator
    const generator = fileURLToPath(
      new URL('../../../../tools/gen-glad-fields.ts', import.meta.url),
    )
    const { gladFields } = (await import(/* @vite-ignore */ generator)) as {
      gladFields(): {
        doc: string[]
        page: string[]
        elements: Record<string, string[]>
        nested: Record<string, string[]>
      }
    }
    // run `bun run gen:glad-fields` when this fails
    const { nested, ...levels } = gladFields()
    expect({
      doc: DOC_FIELDS,
      page: PAGE_FIELDS,
      common: COMMON_ELEMENT_FIELDS,
      elements: ELEMENT_FIELDS,
    }).toEqual(levels)
    expect(
      Object.fromEntries(Object.entries(NESTED_FIELDS).map(([path, k]) => [path, k.split(' ')])),
    ).toEqual(nested)
    expect(Object.keys(ELEMENT_FIELDS).sort()).toEqual([...GLAD_ELEMENT_TYPES].sort())
  }, 120_000)
})

// SPDX-License-Identifier: Apache-2.0
// Each style page wears its own style, readably (docs/spec/styles-site.md).
import { expect, it } from 'vitest'
import { contrast } from '../../../packages/stylepick/src/core/color'
import { promptData } from '../../../packages/stylepick/tools/prompts/data'
import { readable } from '../src/lib/build-data'
import { readStyles } from '../src/lib/paths.mjs'

it('style text colours meet contrast in both schemes', () => {
  for (const { id } of readStyles()) {
    const d = promptData(id, 'en')
    for (const set of [readable(d.palette.light), readable(d.palette.dark)]) {
      for (const role of ['text', 'muted']) {
        expect(contrast(set[role]!, set.ground!), `${id} ${role}`).toBeGreaterThanOrEqual(4.5)
        expect(
          contrast(set[role]!, set.surface!),
          `${id} ${role} on surface`,
        ).toBeGreaterThanOrEqual(4.4)
      }
      for (const role of ['primary', 'accent'])
        expect(contrast(set[role]!, set.ground!), `${id} ${role}`).toBeGreaterThanOrEqual(3)
    }
  }
})

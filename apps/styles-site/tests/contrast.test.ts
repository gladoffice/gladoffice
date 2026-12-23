// SPDX-License-Identifier: Apache-2.0
// Each style page wears its own style, readably (docs/spec/styles-site.md).
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { contrast } from '@gladoffice/stylepick/core/color'
import { promptData } from '@gladoffice/stylepick/tools/prompts/data'
import { readable } from '../src/lib/readable'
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

it("a style page's small links are in the text colour, not the style's own, which is only sure of 3:1", () => {
  const read = (name: string) =>
    readFileSync(new URL(`../src/styles/${name}`, import.meta.url), 'utf8')
  const css = read('site.css') + read('crumbs.css')
  const rules = [...css.matchAll(/([^{}]*)\{([^}]*)\}/g)].filter((m) =>
    /\.top-family a\b|\.template-all\b/.test(m[1]!),
  )
  expect(rules.length).toBeGreaterThan(1)
  for (const [, selector, body] of rules)
    expect(body, selector).not.toMatch(/(^|[\s;])color: var\(--a2?\)/)
})

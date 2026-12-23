// SPDX-License-Identifier: Apache-2.0
// docs/spec/styles-site.md, Browsing the styles, Layout.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const stack = (css: string) =>
  /--font-ui:([^;]+);/
    .exec(css)![1]!
    .split(',')
    .map((name) => name.trim())

it("the site's UI font falls back to the visitor's Arial at Inter's widths, then as the tokens say", () => {
  const css = read('../src/styles/font-fallback.css')
  const [inter, ...system] = stack(read('../../../packages/ui/src/tokens.css'))
  expect(stack(css)).toEqual([inter, "'Inter fallback'", ...system])
  // only fonts the visitor has: nothing to fetch
  expect(css).not.toContain('url(')
  // Arabic, Hebrew, Devanagari, Thai and CJK stay with the system's fonts
  for (const [, ranges] of css.matchAll(/unicode-range: ([^;]+);/g))
    for (const range of ranges!.split(', ')) {
      const [from, to = from] = range.slice(2).split('-')
      for (const code of [0x5d0, 0x627, 0x905, 0xe01, 0x3042, 0x4e00, 0xac00])
        expect(code >= parseInt(from!, 16) && code <= parseInt(to!, 16), range).toBe(false)
    }
})

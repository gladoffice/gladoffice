// SPDX-License-Identifier: Apache-2.0
// Anchor positioning is gated (quality.md, Web platform): a browser without it opens the
// shared dropdown list and the Sheets ribbon lists under their trigger instead of on it.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'

const GATE = '@supports (top: anchor(bottom))'

/** The stylesheet split into what is inside the anchor gate and what is outside it. */
function split(path: string): { gated: string; plain: string } {
  const css = readFileSync(resolve(__dirname, path), 'utf8')
  let gated = ''
  let plain = ''
  let at = 0
  for (let start = css.indexOf(GATE); start >= 0; start = css.indexOf(GATE, at)) {
    plain += css.slice(at, start)
    let depth = 0
    let end = css.indexOf('{', start)
    do {
      if (css[end] === '{') depth++
      else if (css[end] === '}') depth--
      end++
    } while (depth > 0)
    gated += css.slice(start, end)
    at = end
  }
  return { gated, plain: (plain + css.slice(at)).replace(/\/\*[\s\S]*?\*\//g, '') }
}

/** The declarations of `selector`'s own rule outside the gate (comments dropped). */
function plainRule(plain: string, selector: string): string {
  const match = new RegExp(`(?:^|\\})\\s*${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(
    plain,
  )
  return match?.[1] ?? ''
}

it.each([
  ['../src/dropdown.css', ['.gs-dd-pop']],
  ['../../../apps/sheets/src/renderer/styles.css', ['.menu-select-drop', '.sheets-color-pop']],
])(
  'anchor-positioned lists are gated by @supports and fall back to a plain position (%s)',
  (path, selectors) => {
    const { gated, plain } = split(path)
    expect(plain).not.toMatch(/anchor\(|position-anchor|position-try|anchor-size\(/)
    for (const selector of selectors) {
      expect(gated).toContain(selector)
      const rule = plainRule(plain, selector)
      expect(rule).toMatch(/position:\s*absolute/)
      expect(rule).toMatch(/top:\s*calc\(100% \+ \dpx\)/)
    }
  },
)

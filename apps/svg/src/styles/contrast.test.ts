// SPDX-License-Identifier: Apache-2.0
// Text contrast in the editor's chrome (docs/spec/svg-editor.md, Look: Text contrast; the UI
// sweep of 2026-11-18). jsdom paints nothing, so the colours are read from the rules and the
// suite tokens, and the ratio is the WCAG one.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { editorCss, last, split } from './testing'

const { plain } = split(editorCss())
const value = (selector: string, property: string) =>
  last(plain, `.gladoffice-svg ${selector}`, property)

// a URL built from a variable, so the bundler leaves it alone
const tokensPath = '../../../../packages/ui/src/tokens.css'
const tokens = readFileSync(fileURLToPath(new URL(tokensPath, import.meta.url)), 'utf8')

/** the custom properties of the first rule that starts with `selector` */
function props(selector: string): Record<string, string> {
  const open = tokens.indexOf('{', tokens.indexOf(selector))
  const out: Record<string, string> = {}
  for (const [, name, val] of tokens
    .slice(open, tokens.indexOf('}', open))
    .matchAll(/(--[\w-]+):\s*([^;]+);/g))
    out[name!] = val!.trim()
  return out
}
const light = props('\n:root {')
const themes = { light, dark: { ...light, ...props("\n[data-theme='dark'] {") } }

function luminance(hex: string): number {
  const full = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, (c) => c + c) : hex
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
/** the ratio of two `var(--token)` values in both themes */
function expectContrast(fg: string | undefined, bg: string | undefined) {
  const name = (ref: string | undefined) => /^var\((--[\w-]+)\)$/.exec(ref ?? '')?.[1]
  const [fgName, bgName] = [name(fg), name(bg)]
  expect(fgName, String(fg)).toBeDefined()
  expect(bgName, String(bg)).toBeDefined()
  for (const [theme, set] of Object.entries(themes)) {
    const [hi, lo] = [luminance(set[fgName!]!), luminance(set[bgName!]!)].sort((x, y) => y - x)
    expect((hi! + 0.05) / (lo! + 0.05), `${theme} ${fgName} on ${bgName}`).toBeGreaterThanOrEqual(
      4.5,
    )
  }
}

describe('text contrast', () => {
  it('ruler labels sit on the ruler surface: the ticks draw their line as a border', () => {
    // a tick is the label's parent; a fill on it would be the label's background
    for (const tick of ['.timeline-ruler-tick', '.timeline-ruler-tick.is-major'])
      expect(value(tick, 'background'), tick).toBeUndefined()
    expect(value('.timeline-ruler-tick', 'border-left')).toBe('1px solid var(--border-strong)')
    expectContrast(
      value('.timeline-ruler-tick > span', 'color'),
      value('.timeline-ruler', 'background'),
    )
  })

  it('the auto-key record state is the danger fill with its text colour in both themes', () => {
    for (const selector of [
      '.auto-key-canvas-status',
      '.transport-buttons .auto-key-button.is-recording',
    ]) {
      expect(value(selector, 'background'), selector).toBe('var(--danger)')
      expectContrast(value(selector, 'color'), value(selector, 'background'))
    }
  })

  it('the canvas hints take secondary text that reaches 4.5:1 on the canvas', () => {
    expectContrast(value('.canvas-hints', 'color'), 'var(--canvas)')
  })

  it('the timing fields take the number field look, with no spin buttons', () => {
    expect(value('.timeline-setting-input input', 'appearance')).toBe('textfield')
  })
})

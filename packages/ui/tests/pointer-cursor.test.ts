// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Pointer cursor: one zero-specificity base rule in tokens.css.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const css = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../src/tokens.css'),
  'utf8',
)

/** The body of the first `@layer gladoffice-base { … }` block. */
function baseLayer(): string {
  const start = css.indexOf('@layer gladoffice-base {')
  expect(start).toBeGreaterThanOrEqual(0)
  let depth = 0
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1)
  }
  throw new Error('unclosed @layer gladoffice-base')
}

it('every button and dropdown shows the pointer', () => {
  const layer = baseLayer()
  const pointer = /:where\(([^{]*)\)\s*\{\s*cursor: pointer;/.exec(layer)?.[1] ?? ''
  for (const selector of [
    'button:not(:disabled)',
    "[role='button']:not([aria-disabled='true'])",
    'select:not(:disabled)',
    'summary',
    "[role='menuitem']",
    "[role='option']",
    "[role='tab']",
    "input[type='checkbox']:not(:disabled)",
  ]) {
    expect(pointer).toContain(selector)
  }
  const notAllowed =
    /:where\(([^{]*)\)\s*\{\s*cursor: not-allowed !important;/.exec(layer)?.[1] ?? ''
  expect(notAllowed).toContain('button:disabled')
  expect(notAllowed).toContain("[aria-disabled='true']")
  // the base layer comes before any other rule, so every component cursor wins
  expect(css.indexOf('@layer')).toBe(css.indexOf('@layer gladoffice-base {'))
})

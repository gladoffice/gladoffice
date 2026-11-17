// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: long lists are the shared MenuSelect, whose look
// (menu-select.css) applies inside a `gladoffice-form` container with zero specificity.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const css = readFileSync(new URL('../src/menu-select.css', import.meta.url), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
)

it('the shared menu carries zero specificity inside a gladoffice-form container', () => {
  const selectors = [...css.matchAll(/([^{}]+)\{/g)]
    .map((m) => m[1]!.trim())
    .filter((selector) => !selector.startsWith('@'))
  expect(selectors.length).toBeGreaterThan(5)
  for (const selector of selectors)
    expect(selector).toMatch(/^:where\(\.gladoffice-form\) :where\([^{]*\)$/)
  // the menu look (shell.md, Menus): radius 8, padding 4, 7px 10px rows, the menu shadow
  expect(css).toMatch(
    /\.menu-select-drop\)\s*\{[^}]*border-radius: 8px;[^}]*box-shadow: var\(--shadow-menu\)/,
  )
  expect(css).toMatch(/\[role='option'\]\)\s*\{[^}]*padding: 7px 10px;[^}]*border-radius: 5px;/)
  expect(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).toContain(
    '"./menu-select.css": "./src/menu-select.css"',
  )
})

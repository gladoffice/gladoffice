// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: long lists are the shared MenuSelect, whose look
// (menu-select.css) applies inside a `gladoffice-form` container with zero specificity.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

// menu-select.css imports the closed look (menu-select-closed.css, LazySelect's drawn field)
const read = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')
const css = (read('menu-select-closed.css') + read('menu-select.css'))
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace("@import './menu-select-closed.css';", '')

it('the shared menu carries zero specificity inside a gladoffice-form container or a Select', () => {
  const selectors = [...css.matchAll(/([^{}]+)\{/g)]
    .map((m) => m[1]!.trim().replace(/\s+/g, ' '))
    .filter((selector) => !selector.startsWith('@'))
  expect(selectors.length).toBeGreaterThan(5)
  // every part is inside :where(), so nothing in it adds specificity
  for (const selector of selectors)
    expect(selector).toMatch(
      /^:where\(\.gladoffice-form \.menu-select, \.menu-select\.gladoffice-select\)( >)?( :where\([^{]*\))?$/,
    )
  // 44 px rows under a coarse pointer
  expect(css).toMatch(/@media \(pointer: coarse\)[\s\S]*min-height: 44px/)
  // the menu look (shell.md, Menus): radius 8, padding 4, 7px 10px rows, the menu shadow
  expect(css).toMatch(
    /\.menu-select-drop\)\s*\{[^}]*border-radius: 8px;[^}]*box-shadow: var\(--shadow-menu\)/,
  )
  expect(css).toMatch(/\[role='option'\]\)\s*\{[^}]*padding: 7px 10px;[^}]*border-radius: 5px;/)
  // a long label wraps (shell.md, Selects are our own)
  expect(css).toMatch(
    /\[role='option'\]\)\s*\{[^}]*white-space: normal;[^}]*overflow-wrap: anywhere;/,
  )
  expect(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).toContain(
    '"./menu-select.css": "./src/menu-select.css"',
  )
})

// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: what a control draws with a fill or a shadow stays visible
// in the system's high-contrast mode, which keeps only system colours.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

/** the rules a sheet adds in high contrast */
const forced = (name: string) => {
  const css = readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')
  return /@media \(forced-colors: active\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
}

it('high contrast shows which radio is chosen and the dialog close button', () => {
  expect(forced('form-controls.css')).toMatch(
    /input\[type='radio'\]:checked\) \{[^}]*background: Highlight content-box;/,
  )
  expect(forced('dialog-frame.css')).toMatch(/dialog-close\)::after \{\s*background: ButtonText;/)
})

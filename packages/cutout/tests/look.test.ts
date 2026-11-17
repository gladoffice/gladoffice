// SPDX-License-Identifier: Apache-2.0
// The dialog's look (docs/spec/shell.md, UI consistency): Dialogs and Primary buttons.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const source = readFileSync(
  new URL('../src/RemoveBackgroundDialog.svelte', import.meta.url),
  'utf8',
)
const css = source.slice(source.indexOf('<style>'))
/** the declarations of the last rule whose selector ends in `selector` */
function rule(selector: string): string {
  const at = css.lastIndexOf(`  ${selector} {`)
  expect(at, selector).toBeGreaterThanOrEqual(0)
  const open = css.indexOf('{', at)
  return css.slice(open + 1, css.indexOf('}', open))
}

it('the dialog has the large radius and a 1 px border', () => {
  expect(rule('.cutout-panel')).toMatch(/border-radius: var\(--radius-lg\);/)
  expect(rule('.cutout-panel')).toMatch(/border: 1px solid var\(--border\);/)
})

it('the primary is the kind colour of the editor it opens in', () => {
  expect(rule('.cutout-primary')).toMatch(/background: var\(--accent, /)
  expect(rule('.cutout-primary')).toMatch(/color: var\(--on-accent, var\(--surface\)\);/)
  expect(rule('.cutout-primary:hover:not(:disabled)')).toMatch(/background: var\(--accent-dark, /)
})

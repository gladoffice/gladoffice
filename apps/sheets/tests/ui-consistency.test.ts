// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: the Sheets chrome's UI font, focus ring, dialog
// primary buttons, dialog form controls and the File trigger.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const styles = read('../src/renderer/styles.css').replace(/\/\*[\s\S]*?\*\//g, '')

it('the Sheets chrome uses the shared UI font and its controls inherit it', () => {
  expect(styles).toMatch(/:root \{[^}]*font-family: var\(--font-ui\);/)
  expect(styles).not.toMatch(/font-family:\s*'Segoe UI',\s*-apple-system/)
  expect(styles).not.toMatch(/system-ui,\s*sans-serif/)
  expect(styles).toMatch(/\nbutton,\s*input,\s*select,\s*textarea \{\s*font-family: inherit;/)
})

it('the Sheets chrome draws no focus ring of its own', () => {
  const own = [...styles.matchAll(/([^{}]*:focus-visible[^{}]*)\{([^}]*)\}/g)]
    .filter((m) => /outline|box-shadow/.test(m[2]!))
    .map((m) => m[1]!.trim())
  expect(own).toEqual([])
})

it('the Sheets dialogs fill their primary button with the kind colour', () => {
  const primary = styles.match(/\.dialog-actions button\.primary,[^{]*\{([^}]*)\}/)
  expect(primary![1]).toContain('background: var(--accent);')
  expect(styles).not.toContain('--color-btn-primary')
})

it('the Sheets dialogs give their native controls the shared form look', () => {
  expect(read('../src/chrome/dialogs/Dialog.svelte')).toContain(
    'class="format-cells-dialog gladoffice-form {className}"',
  )
  expect(read('../src/renderer/styles.css')).toContain(
    "@import '@gladoffice/ui/form-controls.css';",
  )
})

it('no blanket button rule reaches the File trigger or quick access', () => {
  for (const m of styles.matchAll(/(?:^|\})\s*(button(?::[a-z-]+(?:\([^)]*\))?)*)\s*\{/g)) {
    const selector = m[1]!
    if (/:(hover|active)/.test(selector)) {
      expect(selector).toContain('.gladoffice-file-menu-trigger')
      expect(selector).toContain('.gladoffice-quick-access-button')
    }
  }
})

it('the grid shows white paper behind its transparent cells in a dark interface', () => {
  expect(styles).toMatch(
    /#univer-container section:has\(> canvas\[data-u-comp='render-canvas'\]\) \{\s*background-color: var\(--sheets-paper\) !important;/,
  )
})

it('the Sheets dialog primary buttons read on the kind colour in both themes', () => {
  const primary = styles.match(/\.dialog-actions button\.primary,[^{]*\{([^}]*)\}/)
  expect(primary![1]).toContain('color: var(--surface);')
})

// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: the Docs chrome's UI font, focus ring and dialog
// primary buttons.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const src = join(__dirname, '../src')
const uncommented = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const styles = uncommented(readFileSync(join(src, 'renderer/styles.css'), 'utf8'))

/** the chrome's stylesheets and components (not the fonts the page uses) */
function chrome(dir = src): [string, string][] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'fonts' ? [] : chrome(path)
    if (!/\.(css|svelte)$/.test(entry.name)) return []
    return [[path.slice(src.length + 1), uncommented(readFileSync(path, 'utf8'))]]
  })
}

it('the Docs chrome uses the shared UI font', () => {
  expect(styles).toMatch(/\nbody \{\s*font-family: var\(--font-ui\);/)
  expect(styles).toMatch(/:where\(button, input, select, textarea\) \{\s*font-family: inherit;/)
  for (const [path, css] of chrome()) {
    expect(css, path).not.toMatch(/font-family:\s*'Segoe UI',\s*-apple-system/)
    expect(css, path).not.toMatch(/font(-family)?:[^;]*system-ui,\s*sans-serif/)
  }
})

it('the Docs chrome draws no focus ring of its own', () => {
  const own: string[] = []
  for (const [path, css] of chrome())
    for (const m of css.matchAll(/([^{}]*:focus-visible[^{}]*)\{([^}]*)\}/g))
      if (/outline|box-shadow/.test(m[2]!)) {
        // only the shared ring, moved onto a drawn control or inset on a full-width row
        expect(m[2], m[1]).toContain('outline: 2px solid var(--accent)')
        expect(m[2], m[1]).not.toContain('box-shadow')
        own.push(`${path}: ${m[1]!.trim()}`)
      }
  expect(own).toEqual([
    'renderer/styles.css: .nav-row:focus-visible',
    'renderer/styles.css: .protect-dialog .protect-check input:focus-visible + .ctl',
    'renderer/styles.css: .table-properties-segment input:focus-visible + span',
  ])
})

it('the Docs dialogs fill their primary button with the kind colour', () => {
  const primary = styles.match(
    /\.modal-actions button\.primary,\s*\.modal-actions \.btn-primary \{([^}]*)\}/,
  )
  expect(primary![1]).toContain('background: var(--accent);')
  expect(styles).not.toMatch(/\.modal-actions[^{]*\{[^}]*--color-btn-primary/)
})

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
      if (m[1]!.trim() === '.ink-swatch.active:focus-visible') {
        // the chosen swatch wears the shared ring already, so its focus doubles it
        expect(m[2]).toContain('double var(--accent)')
      } else if (/outline|box-shadow/.test(m[2]!)) {
        // only the shared ring, moved onto a drawn control or inset on a full-width row
        expect(m[2], m[1]).toContain('outline: 2px solid var(--accent)')
        expect(m[2], m[1]).not.toContain('box-shadow')
        own.push(`${path}: ${m[1]!.trim()}`)
      }
  expect(own).toEqual([
    'renderer/styles.css: .nav-row:focus-visible',
    'renderer/styles.css: .protect-dialog .protect-check input:focus-visible + .ctl',
    'renderer/styles.css: .ctx-item:focus-visible',
    "renderer/styles.css: .table-properties-segment input[type='radio']:focus-visible + span",
  ])
})

/** the footer of every Docs dialog: the shared actions row, its last button the primary */
const dialogFiles = () =>
  readdirSync(join(src, 'web-svelte'))
    .filter((name) => name.endsWith('.svelte'))
    .map((name) => [name, readFileSync(join(src, 'web-svelte', name), 'utf8')] as const)

it('the Docs dialogs take the shared dialog frame and no local rule fights it', () => {
  const raw = readFileSync(join(src, 'renderer/styles.css'), 'utf8')
  expect(raw).toMatch(/^[^{]*@import '@gladoffice\/ui\/dialog-frame\.css';/)
  const wrapper = readFileSync(join(src, 'web-svelte/Dialog.svelte'), 'utf8')
  expect(wrapper).toContain('class={`modal gladoffice-dialog gladoffice-form ${className}`}')
  for (const name of ['header', 'title', 'close'])
    expect(wrapper).toContain(`gladoffice-dialog-${name}"`)
  expect(wrapper).toMatch(/<h2 class="gladoffice-dialog-title">/)
  // the wrapper's own card rule keeps no radius, padding, border or shadow
  expect(wrapper.match(/\.modal \{([^}]*)\}/)![1]).not.toMatch(/radius|padding|border|shadow/)
  expect(wrapper).not.toMatch(/@media[^{]*\{\s*\.modal \{[^}]*padding/)
  // the sheet states none of the frame's values for the card, the title or the footer
  expect(styles.match(/\.modal \{([^}]*)\}/)![1]).not.toMatch(/radius|padding|shadow|background/)
  expect(styles).not.toMatch(/\.modal h2/)
  expect(styles).not.toMatch(/\.modal(-actions|\.gs-form)[^{]*\{[^}]*(padding|shadow)/)
  expect(styles).not.toMatch(/modal-actions|btn-ghost/)
})

it('every Docs dialog footer is the shared actions row with the primary last', () => {
  let rows = 0
  for (const [name, source] of dialogFiles()) {
    expect(source, name).not.toContain('modal-actions')
    for (const m of source.matchAll(/<div class="gladoffice-dialog-actions">(.*?)<\/div>/gs)) {
      rows++
      const buttons = [...m[1]!.matchAll(/<button\b[^>]*>/g)].map((b) => b[0])
      expect(buttons.at(-1), name).toContain('gladoffice-dialog-primary')
      expect(buttons.slice(0, -1).join(''), name).not.toContain('gladoffice-dialog-primary')
    }
  }
  expect(rows).toBeGreaterThanOrEqual(25)
})

it('the Docs dialogs give their native controls the shared form look', () => {
  const raw = readFileSync(join(src, 'renderer/styles.css'), 'utf8')
  expect(raw).toMatch(/^[^{]*@import '@gladoffice\/ui\/form-controls\.css';/)
  expect(readFileSync(join(src, 'web-svelte/Dialog.svelte'), 'utf8')).toContain(
    'modal gladoffice-dialog gladoffice-form ${className}',
  )
  // no dialog select rule wipes the shared chevron or the room it takes
  for (const m of styles.matchAll(/\.modal select \{([^}]*)\}/g)) {
    expect(m[1]).not.toMatch(/\bbackground:/)
    expect(m[1]).not.toMatch(/\bpadding:/)
  }
})

it('dim text on a selected fill takes the full text colour in Docs', () => {
  expect(styles).toMatch(
    /\.style-card\.active \.style-card-label,\s*\.list-define-levels button\.selected \.list-define-level-no \{\s*color: var\(--text\);/,
  )
})

it('the Docs dialog primary buttons take the frame, which fills them with the kind colour', () => {
  // the frame paints `.gladoffice-dialog-primary` with --accent on --on-accent (else --surface)
  const frame = readFileSync(join(src, '../../../packages/ui/src/dialog-frame.css'), 'utf8')
  expect(frame).toMatch(
    /gladoffice-dialog-primary\)\s*\{[^}]*background: var\(--accent\);[^}]*color: var\(--on-accent, var\(--surface\)\);/,
  )
  expect(styles).not.toMatch(/gladoffice-dialog-primary/)
})

const rule = (selector: string) =>
  styles.match(new RegExp(`\\n${selector.replace(/[.*()]/g, '\\$&')} \\{([^}]*)\\}`))![1]!

it('the Docs status message keeps the status bar text colour, not dimmed with opacity', () => {
  expect(rule('.status-msg')).not.toMatch(/opacity/)
})

it('the Find panel Go To button is filled with the kind colour', () => {
  expect(rule('.find-action-primary')).toMatch(
    /background: var\(--accent\);\s*border-color: var\(--accent\);\s*color: var\(--on-accent, var\(--surface\)\);/,
  )
  expect(rule('.find-action-primary:hover:not(:disabled)')).toMatch(
    /background: var\(--accent-dark\);/,
  )
})

it('the Find panel and the Styles pane selects take the shared form look', () => {
  const find = readFileSync(join(src, 'web-svelte/Find.svelte'), 'utf8')
  const pane = readFileSync(join(src, 'web-svelte/StylesPane.svelte'), 'utf8')
  expect(find).toContain('class="find-panel gladoffice-form"')
  expect(pane).toContain('class="styles-pane-foot gladoffice-form"')
  // the shared look draws the chevron as a background image and keeps room for it
  for (const selector of ['.find-select', '.styles-pane-foot .gladoffice-select > button']) {
    expect(rule(selector), selector).not.toMatch(/\b(appearance|background|padding):/)
  }
})

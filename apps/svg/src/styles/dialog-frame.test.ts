// SPDX-License-Identifier: Apache-2.0
// The SVG editor's dialogs on the shared dialog frame (docs/spec/shell.md, UI consistency › One
// dialog frame; packages/ui/src/dialog-frame.css, which the shell loads): the Export dialog, the
// shortcuts list and the easing editor take the frame's classes, and no local rule draws the
// frame again. jsdom lays nothing out, so the rules are read from the styles.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (file: string) => readFileSync(resolve(src, file), 'utf8')
const css = read('styles/global.css').replace(/\/\*[\s\S]*?\*\//g, '')

/** the declarations of the rule whose selector is exactly `selector` (the first one) */
function rule(selector: string): string {
  const at = css.indexOf(`\n${selector} {`)
  expect(at, selector).toBeGreaterThanOrEqual(0)
  return css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at))
}

const dialogs = {
  export: ['components/ExportDialog/ExportDialog.svelte', '.gladoffice-svg .export-dialog'],
  easing: ['components/EasingEditor/EasingEditor.svelte', '.gladoffice-svg .easing-editor'],
} as const

describe('SVG dialog frame', () => {
  for (const [name, [file, selector]] of Object.entries(dialogs)) {
    it(`the ${name} dialog takes the frame: a title bar and a close button with no content`, () => {
      const source = read(file)
      expect(source).toMatch(/class="[\w-]+ gladoffice-dialog"/)
      expect(source).toContain('class="gladoffice-dialog-header"')
      expect(source).toMatch(/class="gladoffice-dialog-title"/)
      // the close button draws its × in CSS: it has a name and nothing inside
      expect(source).toMatch(/class="gladoffice-dialog-close"[^>]*aria-label=\{t\('[\w.]+'\)\}/s)
      expect(source).toMatch(/class="gladoffice-dialog-close"[\s\S]*?><\/button\s*>/)
      // its own rule is the layout only: no border, radius, fill, shadow, padding or colour
      expect(rule(selector), selector).not.toMatch(
        /padding|border|background|box-shadow|color:|font/,
      )
    })
  }

  it('the Export dialog has its actions in the footer, the primary Download last', () => {
    const source = read(dialogs.export[0])
    expect(source).toContain('class="export-dialog-footer gladoffice-dialog-actions"')
    const footer = source.slice(source.indexOf('<footer'))
    expect(footer).not.toMatch(/export-action-/)
    // Copy, then Download: the primary is the last button of the footer
    const primary = footer.lastIndexOf('gladoffice-dialog-primary')
    expect(primary).toBeGreaterThan(0)
    expect(footer.slice(primary)).not.toContain('<button')
  })

  it('no rule of the old dialog looks is left', () => {
    for (const gone of [
      '.export-action-',
      '.export-dialog-close',
      '.export-dialog-header',
      '.shortcuts-modal > header',
      '.easing-editor > header',
      ':is(.export-dialog, .shortcuts-modal)',
      ':is(.color-popover, .easing-editor)',
    ])
      expect(css, gone).not.toContain(gone)
    // the grid rows leave the tab strip's and the footer's height to their content
    expect(rule('.gladoffice-svg .export-dialog')).toContain(
      'grid-template-rows: auto auto minmax(0, 1fr) auto',
    )
  })

  it('the export format tabs wrap so every tab stays in sight', () => {
    // ten formats overflow one row at desktop width (826px in a 778px strip, 2026-11-18)
    const strip = rule('.gladoffice-svg .export-dialog-tabs')
    expect(strip).toContain('flex-wrap: wrap')
    expect(strip).not.toContain('overflow-x')
    expect(rule('.gladoffice-svg .export-dialog-tabs button')).toContain('min-height: 38px')
  })

  // the shortcuts list is the shared one (editors.md, Keyboard shortcuts button), a modal
  // <dialog> in the top layer
  it('the shortcuts list is the shared one', () => {
    expect(read('components/ShortcutsModal/ShortcutsModal.svelte')).toContain(
      "from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'",
    )
    expect(css).not.toContain('.shortcuts-modal')
  })

  it('toasts sit above the export dialog', () => {
    // the PDF notices are shown while the dialog is still open: the shared toast is a
    // manual popover in the top layer, above the dialog (shell.md, One editor toast)
    expect(read('../../../packages/ui/src/svelte/ToastHost.svelte')).toContain('popover="manual"')
    expect(css).not.toContain('.toast-list')
  })

  it('the SVG root states the on-accent colour the frame reads', () => {
    expect(read('styles/theme.css')).toContain('--on-accent: var(--kind-svg-on-accent);')
  })

  it('the blanket button rule leaves the primary button its on-accent text', () => {
    // the frame's rules have zero specificity: a blanket `color: inherit` on every button
    // painted Download's label in the text colour on the kind fill (the UI sweep of
    // 2026-11-18 measured 2.0:1 light, 1.8:1 dark)
    const blanket = [...css.matchAll(/\n(\.gladoffice-svg\s+button[^{]*)\{([^}]*)\}/g)].filter(
      ([, , body]) => /\bcolor:/.test(body!),
    )
    expect(blanket.length).toBeGreaterThan(0)
    for (const [, selector] of blanket) expect(selector).toContain('.gladoffice-dialog-primary')
  })
})

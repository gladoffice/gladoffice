// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: the Sheets chrome's UI font, focus ring, dialog
// primary buttons, dialog form controls and the File trigger.
import { readdirSync, readFileSync } from 'node:fs'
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
  // only the shared ring, moved onto a drawn control
  const fields = read('../src/renderer/unit-fields.css')
  expect(fields).toMatch(
    /\.menu-select-edit:has\(input:focus-visible\) \{\s*outline: 2px solid var\(--accent\);/,
  )
})

it('the Sheets dialogs take the shared dialog frame and no local rule fights it', () => {
  expect(read('../src/renderer/styles.css')).toMatch(
    /^[^{]*@import '@gladoffice\/ui\/dialog-frame\.css';/,
  )
  const wrapper = read('../src/chrome/dialogs/Dialog.svelte')
  expect(wrapper).toContain(
    'class="format-cells-dialog gladoffice-dialog gladoffice-form {className}"',
  )
  for (const name of ['header', 'title', 'close'])
    expect(wrapper).toContain(`gladoffice-dialog-${name}"`)
  expect(wrapper).toMatch(/<h2 class="gladoffice-dialog-title">\{title\}<\/h2>/)
  // the card, its title and its footer state none of the frame's values
  expect(styles.match(/\n\.format-cells-dialog \{([^}]*)\}/)![1]).not.toMatch(
    /radius|padding|border|shadow|background/,
  )
  expect(styles).not.toMatch(/\.format-cells-dialog header/)
  expect(styles).not.toMatch(/\.dialog-actions(?!-)/)
  expect(styles).not.toContain('--color-btn-primary')
})

it('every Sheets dialog has a title bar and a footer with the primary last', () => {
  const dir = new URL('../src/chrome/', import.meta.url)
  const files = [
    ...readdirSync(new URL('dialogs/', dir)).map((name) => `dialogs/${name}`),
    'panels/SelectDataDialog.svelte',
  ].filter((name) => name.endsWith('Dialog.svelte') && !name.endsWith('LazyDialog.svelte'))
  expect(files.length).toBeGreaterThanOrEqual(23)
  for (const name of files) {
    let source = readFileSync(new URL(name, dir), 'utf8')
    if (name.endsWith('/Dialog.svelte')) continue
    if (source.includes('<TranslateDocumentDialog')) {
      // the editors' shared dialog, which draws the shared title bar itself; its Close is the
      // primary only while no other button follows (`class={…}`)
      source = read('../../../packages/ai-web/src/TranslateDocumentDialog.svelte').replace(
        "class={result.open ? '' : 'gladoffice-dialog-primary'}",
        '',
      )
      expect(source).toMatch(/gladoffice-dialog-header">\s*<h2 class="gladoffice-dialog-title"/)
    } else {
      // the title bar is the wrapper's: a dialog passes `title`, and draws no header of its own
      expect(source, name).toMatch(/<Dialog\b[^]*?(\btitle=\{|\{title\})/)
      expect(source, name).not.toMatch(/<header>|<h2/)
    }
    expect(source, name).not.toMatch(/class="dialog-actions"/)
    for (const m of source.matchAll(
      /<(div|footer) class="gladoffice-dialog-actions">(.*?)<\/\1>/gs,
    )) {
      const buttons = [...m[2]!.matchAll(/<button\b[^>]*>/g)].map((b) => b[0])
      const last = buttons.at(-1) ?? ''
      // a dialog that only closes has no primary; any primary is the last button
      expect(buttons.slice(0, -1).join(''), name).not.toContain('gladoffice-dialog-primary')
      if (/primary/.test(m[2]!)) expect(last, name).toContain('gladoffice-dialog-primary')
    }
  }
})

it('the Sheets dialogs give their native controls the shared form look', () => {
  expect(read('../src/chrome/dialogs/Dialog.svelte')).toContain(
    'gladoffice-dialog gladoffice-form {className}"',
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

it('the Sheets dialog primary buttons take the frame, which fills them with the kind colour', () => {
  const frame = read('../../../packages/ui/src/dialog-frame.css')
  expect(frame).toMatch(
    /gladoffice-dialog-primary\)\s*\{[^}]*background: var\(--accent\);[^}]*color: var\(--on-accent, var\(--surface\)\);/,
  )
  expect(styles).not.toMatch(/gladoffice-dialog-primary|primary-action/)
})

it('the Sheets status message keeps the status bar text colour, not dimmed with opacity', () => {
  const rule = styles.match(/\n\.status-msg \{([^}]*)\}/)![1]!
  expect(rule).not.toMatch(/opacity/)
})

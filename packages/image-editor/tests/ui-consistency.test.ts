// SPDX-License-Identifier: Apache-2.0
// UI consistency (docs/spec/shell.md, UI consistency; docs/spec/image-editor.md, Look): the
// canvas, selected rows, form controls, the start card, primaries, dialogs, popup rows and
// the File row. jsdom lays nothing out, so the rules are read from the styles.
import { describe, expect, it } from 'vitest'
import editor from '../src/ImageEditor.svelte?raw'
import layersColumn from '../src/editor/LayersColumn.svelte?raw'
import layersPanel from '../src/layers/LayersPanel.svelte?raw'
import history from '../src/HistoryPanel.svelte?raw'
import popups from '../src/editor/PopupMenus.svelte?raw'
import startCard from '../src/StartCard.svelte?raw'
import batch from '../src/batch/BatchDialog.svelte?raw'
import library from '../src/library/LibraryBrowser.svelte?raw'
import modal from '../src/ImageModal.svelte?raw'
import shortcuts from '../src/ShortcutsDialog.svelte?raw'
import canvasSize from '../src/size/CanvasSize.svelte?raw'
import actions from '../src/editor/actions.ts?raw'

const sources = import.meta.glob<string>('../src/**/*.svelte', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** the declarations of the first rule whose selector contains `selector` */
function rule(source: string, selector: string): string {
  const at = source.indexOf(selector)
  expect(at, selector).toBeGreaterThanOrEqual(0)
  const open = source.indexOf('{', at)
  return source.slice(open + 1, source.indexOf('}', open))
}
const style = (source: string) => source.slice(source.indexOf('<style>'))

describe('UI consistency', () => {
  it('the canvas is the shared canvas grey', () => {
    expect(rule(style(editor), '.pe-viewport {')).toMatch(/background: var\(--canvas\);/)
  })

  it('selected rows fill with --bg-selected', () => {
    expect(rule(style(layersColumn), 'li.pe-active {')).toMatch(/background: var\(--bg-selected\);/)
    expect(rule(style(layersPanel), 'li.pe-active {')).toMatch(/background: var\(--bg-selected\);/)
    expect(rule(style(history), 'button[aria-current] {')).toMatch(
      /background: var\(--bg-selected\);/,
    )
    // the flyout and the menus mark the current row with the shared menu's check instead
    // (docs/spec/shell.md, Editor families)
    expect(popups).toContain('gladoffice-menu-check')
  })

  it('the editor and the batch dialog use the shared form controls', () => {
    for (const source of [editor, batch]) {
      // the stylesheet itself comes with the shell's tokens (apps/web/src/main.ts)
      expect(source).toMatch(/class="[^"]*\bgladoffice-form\b/)
    }
    // no local rule fights them: no own border, radius or appearance on a field (the
    // library's search is the shared gallery frame's, docs/spec/gallery-frame.md)
    expect(style(library)).not.toContain('.pe-library-search')
    expect(rule(style(batch), '\n  select {')).not.toMatch(/font:/)
  })

  it('the start card gets the editor buttons and fields, its primary in the kind colour', () => {
    const css = style(editor)
    // the card sits in the shared button lists (desktop and touch), so its buttons are 28 px,
    // radius 6, and in the form controls of the editor root
    expect(css.match(/\.pe-start,\s*\.pe-notices\s*\)\s*button/g)).toHaveLength(2)
    expect(startCard).toContain('class="pe-text-button pe-primary"')
    expect(startCard).toContain('class="pe-start"')
  })

  it('dialog primaries are the kind colour', () => {
    for (const [source, selector] of [
      [editor, ':global(.pe-primary) {'],
      [batch, '.pe-primary {'],
      [modal, '.pe-primary {'],
    ] as const) {
      const primary = rule(style(source), selector)
      expect(primary).toMatch(/background: var\(--accent\);/)
      expect(primary).toMatch(/color: var\(--on-accent, var\(--surface\)\);/)
      expect(rule(style(source), '.pe-primary:hover:not(:disabled)')).toMatch(
        /background: var\(--accent-dark\);/,
      )
    }
    expect(rule(style(canvasSize), ".pe-anchor button[aria-checked='true'] {")).toMatch(
      /var\(--accent\)/,
    )
    // the image modal is the Image editor too: its kind colour
    expect(rule(style(modal), '.pe-modal {')).toContain('--accent: var(--kind-image-accent')
    // the cut-out dialog mounts in the editor, so it reads the editor's kind colour
    expect(actions).toMatch(/openRemoveBackground\(\{[^}]*target: ed\.root/)
    for (const [path, source] of Object.entries(sources))
      expect(source, path).not.toMatch(/background: var\(--color-btn-primary/)
  })

  it('dialogs have the large radius and a 1 px border', () => {
    for (const [source, selector] of [
      [editor, '.pe-dialog {'],
      [shortcuts, '.pe-sc {'],
    ] as const) {
      const decls = rule(style(source), selector)
      expect(decls, selector).toMatch(/border-radius: var\(--radius-lg\);/)
      expect(decls, selector).toMatch(/border: 1px solid var\(--border\);/)
    }
  })

  it("popup rows are the shared menu's rows: 29 px, 7px 10px, radius 5", () => {
    // the flyout and the New adjustment layer menu are shared menus (menu-bar.css), which
    // the editor's blanket button rule leaves alone
    expect(popups.match(/class="gladoffice-menu pe-popup"/g)).toHaveLength(2)
    expect(style(editor)).not.toMatch(/\.pe-popup[^{]*\{/)
  })

  it('no blanket button rule reaches the File trigger or the quick-access buttons', () => {
    // whitespace collapsed, so a selector the formatter wrapped reads as one line
    const css = style(editor).replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')')
    // the blanket look is scoped to the editor's own containers (the File row is none of them)
    expect(
      css.match(
        /:where\(\s*\.pe-options,\s*\.pe-dialog,[^)]*\)\s*button:where\(:not\(\.gladoffice-tool-button\)\)/g,
      ),
    ).toHaveLength(2)
    // hover and disabled reach every button of the editor but those two
    expect(css).toContain(
      'button:hover:not(:disabled, .gladoffice-file-menu-trigger, .gladoffice-quick-access-button)',
    )
    expect(css).toContain(
      'button:disabled:not(.gladoffice-file-menu-trigger, .gladoffice-quick-access-button)',
    )
    // nothing else names a bare button under the root
    for (const m of css.matchAll(/\.pe-root\s*:global\(\s*button\b([^)]*)/g))
      expect(m[1], m[0]).toMatch(/^:(hover|disabled):not\(/)
  })

  it('the editor keeps the one shared focus ring', () => {
    for (const [path, source] of Object.entries(sources)) {
      // the library's cards ring their picture as every gallery's cards do (the template
      // gallery's and the SVG assets'; docs/spec/gallery-frame.md, Look)
      const own = path.endsWith('/library/LibraryBrowser.svelte')
        ? style(source).replace(/\.pe-library-item:focus-visible[^{]*\{[^}]*\}/g, '')
        : // Feather's row takes a menu row's fill on hover and focus, as the shared rows do
          style(source).replace(
            /\.pe-menu-feather > button:is\(:hover, :focus-visible\)[^{]*\{[^}]*\}/g,
            '',
          )
      expect(own.includes(':focus-visible'), path).toBe(false)
    }
  })
})

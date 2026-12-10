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
import library from '../src/library/PictureBrowser.svelte?raw'
import modal from '../src/ImageModal.svelte?raw'
import shortcuts from '../src/ShortcutsDialog.svelte?raw'
import canvasSize from '../src/size/CanvasSize.svelte?raw'
import imageSize from '../src/size/ImageSize.svelte?raw'
import adjustButtons from '../src/adjust/Buttons.svelte?raw'
import quality from '../src/formats/Quality.svelte?raw'
import pdfPage from '../src/formats/PdfPage.svelte?raw'
import discard from '../src/Question.svelte?raw'
import dialogHeader from '../src/DialogHeader.svelte?raw'
import actions from '../src/editor/long-actions.ts?raw'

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
    // the batch dialog's choices are the shared Select: only its place in the row is local
    expect(style(batch)).not.toMatch(/\n {2}select \{/)
    expect(rule(style(batch), ':global(.gladoffice-select) {')).not.toMatch(/font:|border|radius/)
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

  it('the card dialogs and the shortcuts list take the shared dialog frame', () => {
    // the stylesheet itself comes with the shell (apps/web/src/main.ts, packages/ui/src/dialog-frame.css)
    expect(editor).toContain("'pe-dialog gladoffice-dialog'")
    // the shortcuts list is the shared one (docs/spec/editors.md, Keyboard shortcuts button)
    expect(shortcuts).toContain("from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'")
    // so neither draws the frame again: no padding, border, radius, fill or shadow of its own
    for (const [source, selector] of [[editor, '.pe-dialog {']] as const) {
      const decls = rule(style(source), selector)
      expect(decls, selector).not.toMatch(/padding|border|background|box-shadow|color:/)
    }
    // the floating card keeps its position
    expect(rule(style(editor), '.pe-dialog {')).toMatch(/position: absolute;/)
    expect(rule(style(editor), '.pe-dialog-centred {')).toMatch(/top: 50%;/)
    // the title bar is one component: the title, and a close button that has no content
    expect(dialogHeader).toContain('class="gladoffice-dialog-header"')
    expect(dialogHeader).toContain('class="gladoffice-dialog-title"')
    expect(dialogHeader).toMatch(/class="gladoffice-dialog-close"[^>]*aria-label=\{close\}/)
    // the picture browser has no close button of its own: the shell's library dialog has it
    expect(style(library)).not.toContain('.pe-library-close')
  })

  it('every card dialog has a title bar with a close button and actions with the primary last', () => {
    for (const [name, source] of Object.entries({
      imageSize,
      canvasSize,
      adjustButtons,
      quality,
      pdfPage,
      discard,
      batch,
    })) {
      expect(source, name).toContain('<DialogHeader')
      expect(source, name).not.toMatch(/<h3[ >]/)
      expect(source, name).not.toMatch(/pe-[a-z]+-buttons/)
      const at = source.indexOf('class="gladoffice-dialog-actions')
      expect(at, name).toBeGreaterThan(0)
      const actions = source.slice(at, source.indexOf('</div>\n', at))
      // the frame's buttons: no class of the editor's own look on the actions
      expect(actions, name).not.toMatch(/pe-text-button|pe-primary/)
      // the primary is the last button of the row (DOM order), so it sits at the end edge
      const primary = actions.lastIndexOf('gladoffice-dialog-primary')
      expect(primary, name).toBeGreaterThan(0)
      expect(actions.slice(primary), name).not.toContain('<button')
      // no rule of its own for a heading or the buttons
      expect(style(source), name).not.toMatch(/\bh3\b|-buttons \{|\.pe-primary/)
    }
    // the batch dialog's own button rule does not reach the actions
    expect(style(batch)).toContain('.pe-batch-body button {')
    expect(style(batch)).not.toMatch(/\n {2}button \{/)
  })

  it("popup rows are the shared menu's rows: 29 px, 7px 10px, radius 5", () => {
    // the flyout, Move's right-click layers menu and the New adjustment layer menu are shared
    // menus (menu-bar.css), which the editor's blanket button rule leaves alone
    expect(popups.match(/class="gladoffice-menu pe-popup"/g)).toHaveLength(3)
    expect(style(editor)).not.toMatch(/\.pe-popup[^{]*\{/)
  })

  it('no blanket button rule reaches the File trigger or the quick-access buttons', () => {
    // whitespace collapsed, so a selector the formatter wrapped reads as one line
    const css = style(editor).replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')')
    // the blanket look is scoped to the editor's own containers (the File row is none of them)
    expect(
      css.match(
        /:where\(\s*\.pe-options,\s*\.pe-dialog,[^)]*\)\s*button:not\(:where\(\.gladoffice-tool-button[,)]/g,
      ),
    ).toHaveLength(2)
    // nor the toolbar buttons (menu-bar.css), the dialog frame's close button and actions,
    // and a shared menu's rows inside them (the status bar's zoom menu) and a shared Select's
    // trigger and rows, which the shared pieces style
    expect(css).toContain(
      'button:not(:where(.gladoffice-tool-button, .gladoffice-dialog-close, .gladoffice-dialog-actions *, .gladoffice-menu > button, .gladoffice-select button))',
    )
    // hover and disabled reach every button of the editor but those two and a dialog's primary
    expect(css).toMatch(
      /button:hover:not\(\s*:disabled,\s*\.gladoffice-file-menu-trigger,\s*\.gladoffice-quick-access-button,\s*\.gladoffice-dialog-primary\s*\)/,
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
      const own = path.endsWith('/library/PictureBrowser.svelte')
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

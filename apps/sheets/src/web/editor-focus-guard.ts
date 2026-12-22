// SPDX-License-Identifier: Apache-2.0
import { DocSelectionRenderService } from '@univerjs/docs-ui'

const FILE_MENU = '.gladoffice-file-menu-trigger, .gladoffice-file-menu-panel'

/**
 * Late Univer selection updates must not move focus back from the shell, nor away from the
 * File menu while the user's last press was on it: Univer focuses its cell editor on every
 * selection set, and its start-up sync can land after the menu opened or closed (shell.md,
 * File menu). Any other press hands the focus to the grid: a cell (a press on the grid clears
 * the File-menu press) or a Ctrl/⌘ chord on File, which chrome-key-route.ts gives the grid
 * by focusing it through this method. Installed before the chrome's key listeners, so a chord
 * is seen here first.
 */
export function installEditorFocusGuard(): () => void {
  const prototype = DocSelectionRenderService.prototype
  const original = prototype.focus
  let pressedFileMenu = false
  const press = (event: Event) => {
    const chord = event instanceof KeyboardEvent && (event.ctrlKey || event.metaKey)
    pressedFileMenu = !chord && event.target instanceof Element && !!event.target.closest(FILE_MENU)
  }
  // Focus arriving in Univer's own parts is the user's: Firefox fires focusin on the grid's canvas, for
  // the click that brings the window back, before document.hasFocus() turns true (shell.md)
  let arriving = false
  const arrive = (event: Event) => {
    if (!(event.target instanceof HTMLElement && event.target.dataset.uComp)) return
    arriving = true
    setTimeout(() => (arriving = false))
  }
  addEventListener('pointerdown', press, true)
  addEventListener('keydown', press, true)
  addEventListener('focusin', arrive, true)
  function focus(this: DocSelectionRenderService): void {
    if (!document.hasFocus() && !arriving) return
    if (pressedFileMenu && document.activeElement?.closest(FILE_MENU)) return
    original.call(this)
    // Chromium can focus the editor with no caret right after the frame was inert (a file
    // opening): the keys typed then went nowhere until a click on a cell
    const editor = document.activeElement
    const selection = document.getSelection()
    if (
      editor instanceof HTMLElement &&
      editor.dataset.uComp === 'editor' &&
      !editor.contains(selection?.anchorNode ?? null)
    )
      selection?.collapse(editor, 0)
  }
  prototype.focus = focus
  return () => {
    removeEventListener('pointerdown', press, true)
    removeEventListener('keydown', press, true)
    removeEventListener('focusin', arrive, true)
    if (prototype.focus === focus) prototype.focus = original
  }
}

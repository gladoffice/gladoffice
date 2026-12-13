// SPDX-License-Identifier: Apache-2.0
import { DocSelectionRenderService } from '@univerjs/docs-ui'

const FILE_MENU = '.gladoffice-file-menu-trigger, .gladoffice-file-menu-panel'

/**
 * Late Univer selection updates must not move focus back from the shell, nor away from the
 * File menu while the user's last press was on it: Univer focuses its cell editor on every
 * selection set, and its start-up sync can land after the menu opened or closed (shell.md,
 * File menu). A press anywhere else, a cell included (Univer's canvas takes no focus, so
 * File keeps it), hands the focus back to the grid as before.
 */
export function installEditorFocusGuard(): () => void {
  const prototype = DocSelectionRenderService.prototype
  const original = prototype.focus
  let pressedFileMenu = false
  const press = (event: Event) => {
    pressedFileMenu = event.target instanceof Element && !!event.target.closest(FILE_MENU)
  }
  addEventListener('pointerdown', press, true)
  addEventListener('keydown', press, true)
  function focus(this: DocSelectionRenderService): void {
    if (!document.hasFocus()) return
    if (pressedFileMenu && document.activeElement?.closest(FILE_MENU)) return
    original.call(this)
  }
  prototype.focus = focus
  return () => {
    removeEventListener('pointerdown', press, true)
    removeEventListener('keydown', press, true)
    if (prototype.focus === focus) prototype.focus = original
  }
}

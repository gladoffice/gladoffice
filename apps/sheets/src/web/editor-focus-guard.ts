// SPDX-License-Identifier: Apache-2.0
import { DocSelectionRenderService } from '@univerjs/docs-ui'

/**
 * Late Univer selection updates must not move focus back from the shell, nor out of the open
 * File menu: Univer's start-up selection sync can land after it opened (shell.md, File menu,
 * the menu keeps its navigation keys). Univer's own menus are left alone: its sheet switcher
 * runs the command that focuses the grid before the menu closes.
 */
export function installEditorFocusGuard(): () => void {
  const prototype = DocSelectionRenderService.prototype
  const original = prototype.focus
  function focus(this: DocSelectionRenderService): void {
    if (document.hasFocus() && !document.activeElement?.closest('.gladoffice-file-menu-panel'))
      original.call(this)
  }
  prototype.focus = focus
  return () => {
    if (prototype.focus === focus) prototype.focus = original
  }
}

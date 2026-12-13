// SPDX-License-Identifier: Apache-2.0
import { DocSelectionRenderService } from '@univerjs/docs-ui'

/**
 * Late Univer selection updates must not move focus back from the shell, nor out of an open
 * menu: Univer's start-up selection sync can land after the File menu opened (shell.md, File
 * menu, the menu keeps its navigation keys).
 */
export function installEditorFocusGuard(): () => void {
  const prototype = DocSelectionRenderService.prototype
  const original = prototype.focus
  function focus(this: DocSelectionRenderService): void {
    if (document.hasFocus() && !document.activeElement?.closest('[role="menu"]'))
      original.call(this)
  }
  prototype.focus = focus
  return () => {
    if (prototype.focus === focus) prototype.focus = original
  }
}

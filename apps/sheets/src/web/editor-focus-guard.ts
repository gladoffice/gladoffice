// SPDX-License-Identifier: Apache-2.0
import { DocSelectionRenderService } from '@univerjs/docs-ui'

/** Late Univer selection updates must not move focus back from the shell. */
export function installEditorFocusGuard(): () => void {
  const prototype = DocSelectionRenderService.prototype
  const original = prototype.focus
  function focus(this: DocSelectionRenderService): void {
    if (document.hasFocus()) original.call(this)
  }
  prototype.focus = focus
  return () => {
    if (prototype.focus === focus) prototype.focus = original
  }
}

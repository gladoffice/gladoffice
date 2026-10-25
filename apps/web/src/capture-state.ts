// SPDX-License-Identifier: Apache-2.0
import type { EditorKind } from '@gladoffice/platform'

export class BackgroundCaptureDeferred extends Error {
  constructor() {
    super('Background capture deferred while an editor gesture is active.')
    this.name = 'BackgroundCaptureDeferred'
  }
}

/**
 * Spreadsheet serialization commits an active cell edit. Docs text stays safe to
 * capture, but an in-place header, footer or text box edit would be closed. A slide's
 * open text box is captured as typed and stays open (the artboard's `documentNow`), so
 * Slides waits only for a pointer gesture (docs/spec/quality.md, Data safety).
 */
export function shouldDeferBackgroundCapture(
  kind: EditorKind,
  state: { pointerActive: boolean; focused: boolean; editableActive: boolean; editing?: boolean },
): boolean {
  if (kind === 'docs') return state.focused && state.editing === true
  if (kind === 'slides') return state.pointerActive
  if (kind !== 'sheets') return false
  return state.pointerActive || (state.focused && (state.editing ?? state.editableActive))
}

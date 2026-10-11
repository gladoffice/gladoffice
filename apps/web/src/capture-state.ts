// SPDX-License-Identifier: Apache-2.0
import type { EditorKind } from '@gladoffice/platform'

export class BackgroundCaptureDeferred extends Error {
  constructor() {
    super('Background capture deferred while an editor gesture is active.')
    this.name = 'BackgroundCaptureDeferred'
  }
}

/**
 * Spreadsheet/presentation serialization commits active edit widgets. Docs text stays
 * safe to capture, but an in-place header, footer or text box edit would be closed.
 */
export function shouldDeferBackgroundCapture(
  kind: EditorKind,
  state: { pointerActive: boolean; focused: boolean; editableActive: boolean; editing?: boolean },
): boolean {
  if (kind === 'docs') return state.focused && state.editing === true
  if (kind !== 'sheets' && kind !== 'slides') return false
  return state.pointerActive || (state.focused && (state.editing ?? state.editableActive))
}

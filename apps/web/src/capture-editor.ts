// SPDX-License-Identifier: Apache-2.0
import type { EditorHandle } from '@gladoffice/platform'
import type { ShellToEditor } from './protocol'

/** Both editor hosts preserve the shell's purpose when requesting bytes. */
export function captureEditor(
  handle: Pick<EditorHandle, 'save'>,
  request: Pick<Extract<ShellToEditor, { type: 'serialize' }>, 'background'>,
) {
  return handle.save({ background: request.background })
}

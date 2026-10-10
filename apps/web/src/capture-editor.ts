// SPDX-License-Identifier: Apache-2.0
import type { EditorHandle } from '@gladoffice/platform'
import type { ShellToEditor } from './protocol'

/** Both editor hosts preserve the shell's purpose, and a chosen Save As format, when requesting bytes. */
export function captureEditor(
  handle: Pick<EditorHandle, 'save'>,
  request: Pick<Extract<ShellToEditor, { type: 'serialize' }>, 'background' | 'format'>,
) {
  return handle.save({
    background: request.background,
    ...(request.format ? { format: request.format } : {}),
  })
}

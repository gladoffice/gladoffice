// SPDX-License-Identifier: Apache-2.0
import type { EditorHandle } from '@gladoffice/platform'
import type { ShellToEditor } from './protocol'

/**
 * Both editor hosts preserve the shell's purpose, and a chosen Save As format and font
 * embedding, when requesting bytes; `onProgress` reports that a slow capture is still moving.
 */
export function captureEditor(
  handle: Pick<EditorHandle, 'save'>,
  request: Pick<
    Extract<ShellToEditor, { type: 'serialize' }>,
    'background' | 'format' | 'agent' | 'settings' | 'fonts'
  >,
  onProgress?: () => void,
) {
  return handle.save({
    background: request.background,
    ...(request.format ? { format: request.format } : {}),
    ...(request.agent ? { agent: true } : {}),
    ...(request.settings ? { settings: request.settings } : {}),
    ...(request.fonts ? { fonts: request.fonts } : {}),
    ...(onProgress ? { onProgress } : {}),
  })
}

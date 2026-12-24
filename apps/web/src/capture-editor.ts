// SPDX-License-Identifier: Apache-2.0
import type { EditorHandle, OfficeFile } from '@gladoffice/platform'
import type { ShellToEditor } from './protocol'

/**
 * Both editor hosts preserve the shell's purpose, and a chosen Save As format and font
 * embedding, when requesting bytes; `onProgress` reports that a slow capture is still moving.
 */
export function captureEditor(
  handle: Pick<EditorHandle, 'save'>,
  request: Pick<
    Extract<ShellToEditor, { type: 'serialize' }>,
    'background' | 'small' | 'format' | 'ownFormat' | 'agent' | 'settings' | 'fonts' | 'copy'
  >,
  onProgress?: () => void,
) {
  return handle.save({
    background: request.background,
    ...(request.small ? { small: true } : {}),
    ...(request.copy ? { copy: true } : {}),
    ...(request.format ? { format: request.format } : {}),
    ...(request.ownFormat ? { ownFormat: true } : {}),
    ...(request.agent ? { agent: true } : {}),
    ...(request.settings ? { settings: request.settings } : {}),
    ...(request.fonts ? { fonts: request.fonts } : {}),
    ...(onProgress ? { onProgress } : {}),
  })
}

/**
 * A host's last capture for a Save (not a recovery copy's): its bytes stay here, so the
 * shell's `saved` for it names the capture instead of sending the bytes back, and the editor
 * gets its own array again (docs/spec/quality.md, Saves and opens off the page).
 */
export function createCaptureKeeper() {
  // only the last Save capture asked, and only until the shell drops it: a late answer to one
  // the shell gave up on never replaces it (docs/spec/shell.md, Save state)
  let asked: string | undefined
  let kept: { requestId: string; bytes: Uint8Array } | undefined
  return {
    ask(requestId: string, background: boolean | undefined): void {
      if (!background) asked = requestId
    },
    drop(requestId: string): void {
      if (asked === requestId) asked = undefined
      if (kept?.requestId === requestId) kept = undefined
    },
    keep(requestId: string, background: boolean | undefined, file: OfficeFile): void {
      if (!background && requestId === asked) kept = { requestId, bytes: file.bytes }
    },
    /** the saved file with its bytes; undefined for a capture this host no longer keeps */
    savedFile(message: Extract<ShellToEditor, { type: 'saved' }>): OfficeFile | undefined {
      if (!('capture' in message)) return message.file
      if (kept?.requestId !== message.capture) return undefined
      const { bytes } = kept
      kept = undefined
      return { ...message.file, bytes }
    },
  }
}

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
    'background' | 'format' | 'agent' | 'settings' | 'fonts' | 'copy'
  >,
  onProgress?: () => void,
) {
  return handle.save({
    background: request.background,
    ...(request.copy ? { copy: true } : {}),
    ...(request.format ? { format: request.format } : {}),
    ...(request.agent ? { agent: true } : {}),
    ...(request.settings ? { settings: request.settings } : {}),
    ...(request.fonts ? { fonts: request.fonts } : {}),
    ...(onProgress ? { onProgress } : {}),
  })
}

/**
 * A host's last capture for a Save (not a recovery copy's, nor a copy for elsewhere, which a
 * Save's `saved` never names): its bytes stay here, so the shell's `saved` for it names the
 * capture instead of sending the bytes back, and the editor gets its own array again
 * (docs/spec/quality.md, Saves and opens off the page). One capture at most: a newer one
 * replaces it, and the shell's `release-capture` (a cancelled picker, a failed save) or its
 * `saved` frees it. The shell names a capture only while no older Save of the tab may still
 * answer, so a late answer replacing it is never one the shell names.
 */
export function createCaptureKeeper() {
  let kept: { id: string; bytes: Uint8Array } | undefined
  return {
    keep(
      request: Pick<
        Extract<ShellToEditor, { type: 'serialize' }>,
        'requestId' | 'background' | 'copy'
      >,
      file: OfficeFile,
    ): void {
      if (request.background || request.copy) return
      kept = { id: request.requestId, bytes: file.bytes }
    },
    /** the shell will not name capture `id`: its bytes go */
    release(id: string): void {
      if (kept?.id === id) kept = undefined
    },
    /**
     * the saved file with its bytes; undefined for a capture this host no longer keeps (the
     * shell leaves the bytes out only when it is certain this host keeps them)
     */
    savedFile(message: Extract<ShellToEditor, { type: 'saved' }>): OfficeFile | undefined {
      if (!('capture' in message)) {
        kept = undefined
        return message.file
      }
      if (kept?.id !== message.capture) return undefined
      const { bytes } = kept
      kept = undefined
      return { ...message.file, bytes }
    },
  }
}

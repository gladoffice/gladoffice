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
 * (docs/spec/quality.md, Saves and opens off the page). Kept by the editor's counter: a
 * capture of an older counter (a Save the shell gave up on, answering late) never replaces
 * a newer one the shell may be naming; captures at the newest counter are kept side by side
 * until the shell names one.
 */
export function createCaptureKeeper() {
  let kept = new Map<string, Uint8Array>()
  let newest = -Infinity
  return {
    keep(
      request: Pick<
        Extract<ShellToEditor, { type: 'serialize' }>,
        'requestId' | 'background' | 'copy'
      >,
      file: OfficeFile & { revision?: number },
    ): void {
      if (request.background || request.copy) return
      const revision = file.revision ?? -Infinity
      if (revision < newest) return
      if (revision > newest) kept = new Map()
      newest = revision
      kept.set(request.requestId, file.bytes)
    },
    /**
     * the saved file with its bytes; undefined for a capture this host no longer keeps (the
     * shell leaves the bytes out only when it is certain this host keeps them)
     */
    savedFile(message: Extract<ShellToEditor, { type: 'saved' }>): OfficeFile | undefined {
      if (!('capture' in message)) return message.file
      const bytes = kept.get(message.capture)
      if (!bytes) return undefined
      kept = new Map()
      return { ...message.file, bytes }
    },
  }
}

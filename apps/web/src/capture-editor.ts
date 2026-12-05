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
  > & { requestId?: string },
  onProgress?: () => void,
) {
  return handle.save({
    background: request.background,
    // the capture's id, which `saved` names (never a recovery copy's)
    ...(request.requestId && !request.background ? { capture: request.requestId } : {}),
    ...(request.copy ? { copy: true } : {}),
    ...(request.format ? { format: request.format } : {}),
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
  let kept: { requestId: string; bytes: Uint8Array } | undefined
  return {
    keep(requestId: string, background: boolean | undefined, file: OfficeFile): void {
      if (!background) kept = { requestId, bytes: file.bytes }
    },
    /**
     * the saved file with its bytes; undefined for a capture this host no longer keeps (the
     * shell leaves the bytes out only when it is certain this host keeps them)
     */
    savedFile(message: Extract<ShellToEditor, { type: 'saved' }>): OfficeFile | undefined {
      if ('bytes' in message.file) return message.file
      if (!kept || kept.requestId !== message.capture) return undefined
      const { bytes } = kept
      kept = undefined
      return { ...message.file, bytes }
    },
  }
}

// SPDX-License-Identifier: Apache-2.0
import { invoke, isTauri, isTauriFrame, isTauriMobile } from './tauri'

/**
 * The desktop app's reader of installed font files (docs/spec/font-embedding.md, section 8):
 * the `font_file` command, which answers an empty buffer when no installed face matches.
 * Null outside the desktop app (a browser, the mobile app), which has no such reader.
 */
export function desktopFontReader():
  | ((query: { family: string; bold: boolean; italic: boolean }) => Promise<Uint8Array | null>)
  | null {
  if ((!isTauri() && !isTauriFrame()) || isTauriMobile()) return null
  return async ({ family, bold, italic }) => {
    const bytes = await invoke<ArrayBuffer>('font_file', { family, bold, italic })
    return bytes && bytes.byteLength > 0 ? new Uint8Array(bytes) : null
  }
}

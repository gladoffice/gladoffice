// SPDX-License-Identifier: Apache-2.0
/**
 * The Info of the open `.gladdoc` as its file holds it (docs/spec/gladdoc.md, Docs editor,
 * Info): with the authors' roles, the license, the source and every language, which the Word
 * package the editor works on cannot hold. File › Document properties shows it while the
 * session has chosen none. The codec (`gladdoc-format.ts`) sets it when a `.gladdoc` opens or
 * saves; the mount clears it when it closes. This module stays light: the codec stays lazy.
 */
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'

let opened: DocInfo | null = null

/** Store the open `.gladdoc`'s Info; null when it closes. */
export function setGitFileInfo(info: DocInfo | null): void {
  opened = info
}

/** The open `.gladdoc`'s Info as opened or last saved; null for any other document. */
export const openedGitFileInfo = (): DocInfo | null => opened

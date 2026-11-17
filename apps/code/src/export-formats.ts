// SPDX-License-Identifier: Apache-2.0
// What File's Export to Word and Export to EPUB write for the open file, as the workspace
// control's export list (docs/spec/conversions.md 10.7). Pure: the conversion table's
// generator reads it in Node.
import type { SaveFormat } from '@gladoffice/platform'

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const docx: SaveFormat = { id: 'docx', extensions: ['docx'], mimeType: DOCX_MIME }
const epub: SaveFormat = { id: 'epub', extensions: ['epub'], mimeType: 'application/epub+zip' }

/** Word for Markdown and HTML, EPUB for Markdown; nothing for any other file. */
export function codeExportFormats(fileName: string): SaveFormat[] {
  const extension = /\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase()
  if (extension === 'md' || extension === 'markdown') return [{ ...docx }, { ...epub }]
  if (extension === 'html' || extension === 'htm') return [{ ...docx }]
  return []
}

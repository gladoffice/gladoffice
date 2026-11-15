// SPDX-License-Identifier: Apache-2.0
/**
 * Office text through the shared file-parse extractors (docx-engine for Word).
 * Imported by subpath: the package root also exports Node-only parsers.
 * Runs inside the attachment worker in the browser.
 */
import { docxToText } from '@gladoffice/file-parse/docx'
import { pptxToText } from '@gladoffice/file-parse/pptx'
import { xlsxToText } from '@gladoffice/file-parse/xlsx'

import type { OfficeKind } from './agent-attachments-office-types'

export function extractOfficeText(kind: OfficeKind, bytes: Uint8Array): Promise<string> {
  if (kind === 'docx') return docxToText(bytes)
  if (kind === 'pptx') return pptxToText(bytes)
  return xlsxToText(bytes)
}

// SPDX-License-Identifier: Apache-2.0
/**
 * Office text through the shared file-parse extractors (docx-engine for Word).
 * Imported by relative path: the package root also exports Node-only parsers.
 * Runs inside the attachment worker in the browser.
 */
import { docxToText } from '../../file-parse/src/docx'
import { pptxToText } from '../../file-parse/src/pptx'
import { xlsxToText } from '../../file-parse/src/xlsx'

import type { OfficeKind } from './agent-attachments-office-types'

export type { OfficeKind } from './agent-attachments-office-types'

export function extractOfficeText(kind: OfficeKind, bytes: Uint8Array): Promise<string> {
  if (kind === 'docx') return docxToText(bytes)
  if (kind === 'pptx') return pptxToText(bytes)
  return xlsxToText(bytes)
}

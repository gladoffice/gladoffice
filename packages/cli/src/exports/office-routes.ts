// SPDX-License-Identifier: Apache-2.0
// The office area's headless export routes (exports/types.ts): data only, loaded at startup.
// Word and Excel to PDF by their own editors in a local browser (docs/spec/conversions.md,
// Word and Excel to PDF).
import type { ExportArea } from './types'

/** source extension → the editor whose Export PDF makes the file */
export const OFFICE_PDF_EDITOR = { docx: 'docs', xlsx: 'sheets' } as const

export const OFFICE_EXPORTS: ExportArea = {
  name: 'office',
  routes: { docx: ['pdf'], xlsx: ['pdf'] },
  notes: ['docx,xlsx → pdf (the Docs or Sheets Export PDF, in a local Chrome)'],
  load: () => import('./office'),
}

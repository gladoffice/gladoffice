// SPDX-License-Identifier: Apache-2.0
// The office area's headless export routes (exports/types.ts) and their flags, loaded at
// startup. Word and Excel to PDF by their own editors in a local browser
// (docs/spec/conversions.md, Word and Excel to PDF).
import { PDF_MARKUP, type PdfMarkup } from '@gladoffice/platform/export-settings'
import { flagString, type ParsedArgs } from '../args'
import { CliError, EXIT } from '../result'
import type { ExportArea } from './types'

/** source extension → the editor whose Export PDF makes the file */
export const OFFICE_PDF_EDITOR = { docx: 'docs', xlsx: 'sheets' } as const

export const OFFICE_EXPORTS: ExportArea = {
  name: 'office',
  routes: { docx: ['pdf', 'zip'], xlsx: ['pdf'] },
  notes: [
    'docx,xlsx → pdf (the Docs or Sheets Export PDF, in a local Chrome)',
    'docx → zip (Export Pages as Images: a PNG per page of that PDF, 192 dpi)',
  ],
  load: () => import('./office'),
}

/** `--markup all|none` of `convert` and `render`: a .docx's only (docs-pdf-export.md, Markup) */
export function markupFlag(args: ParsedArgs, from: string): { markup?: PdfMarkup } {
  const markup = flagString(args, 'markup') ?? 'all'
  if (
    !PDF_MARKUP.includes(markup as PdfMarkup) ||
    (from !== 'docx' && args.flags.markup !== undefined)
  )
    throw new CliError(EXIT.usage, `--markup ${markup}: a .docx takes all or none`, undefined, {
      reason: 'invalid_argument',
      suggestion:
        '--markup all (comments and revisions shown, the default) or none (the final text)',
    })
  return from === 'docx' ? { markup: markup as PdfMarkup } : {}
}

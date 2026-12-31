// SPDX-License-Identifier: Apache-2.0
// The open workbook for a translation (docs/spec/translate-document.md, Workbooks): captured as a
// file, whose texts are read and written in the engine worker.
import type { EditorCapture, EditorSaveOptions } from '@gladoffice/platform'
import type { DocumentEdits } from '@gladoffice/platform/document-edits'
import type { TranslatableText } from '@gladoffice/i18n/translate-texts'
import type { WorkbookTextEdits } from '@gladoffice/sheets-core/workbook-texts'
import type { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import type { engineApart } from './engine-apart'
import type { WorkbookTexts } from './engine-tasks'
import { hasMacros } from '@gladoffice/ooxml-repair/has-macros'
import { mimeTypeFor } from './sheets-converter'

interface Bridge {
  save(options: EditorSaveOptions): Promise<EditorCapture>
  edits: DocumentEdits
  engine: { client: XlsxWorkerClient; run: ReturnType<typeof engineApart> }
}

export interface CapturedTexts extends WorkbookTexts {
  name: string
  mimeType: string
  /** the workbook is still as it was captured */
  unchanged(): boolean
  /** the edits that write a translation; `tooLong` are the texts Excel has no room for */
  edits(given: Record<string, string>, lang: string): Promise<WorkbookTranslation>
  /** the translated workbook as a file */
  copy(
    given: Record<string, string>,
    lang: string,
  ): Promise<{ bytes: Uint8Array; tooLong: TranslatableText[] }>
}
export interface WorkbookTranslation {
  edits: WorkbookTextEdits
  tooLong: TranslatableText[]
}

export async function captureTexts({
  save,
  edits,
  engine: { client, run },
}: Bridge): Promise<CapturedTexts> {
  // as .xlsm nothing is left out, and no other format (.gladsheet, .xls) is written
  const { bytes, rev, name } = await save({ background: true, copy: true, format: 'xlsm' })
  const format = hasMacros(bytes) ? 'xlsm' : 'xlsx'
  const task = <T>(task: string, ...args: unknown[]) => run<T>(task, [client.hold(bytes), ...args])
  return {
    ...(await task<WorkbookTexts>('workbookTexts')),
    name: `${name.replace(/\.[^.]+$/, '')}.${format}`,
    mimeType: mimeTypeFor(format),
    unchanged: () => edits.rev === rev,
    edits: (given, lang) => task('workbookTextEdits', given, lang),
    async copy(given, lang) {
      const { bytes, tooLong } = await task<{ bytes: Uint8Array; tooLong: TranslatableText[] }>(
        'translatedWorkbook',
        given,
        lang,
      )
      const { withoutFormulaValues } = await import('./formula-results')
      return { bytes: await withoutFormulaValues(client, bytes, { generated: true }), tooLong }
    },
  }
}

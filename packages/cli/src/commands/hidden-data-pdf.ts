// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean` of a PDF with the PDF editor's engine (docs/spec/pdf-agent.md,
// Command line and MCP): the same found-and-remove contract as the Office files.
import { engineLoadError, loadPdfium, pdfLoadCliError } from '../formats/pdf'
import { readInput } from '../fs'
import { CliError, EXIT } from '../result'
import type { HiddenSource } from './hidden-data-run'
import type { PdfHiddenCategory } from '@gladoffice/pdf/headless'

export async function pdfHiddenSource(
  path: string,
  password: string | undefined,
): Promise<HiddenSource> {
  const bytes = readInput(path)
  await loadPdfium()
  const { PDF_HIDDEN_CATEGORIES, PDF_HIDDEN_DEFAULTS, cleanPdfHiddenData, inspectPdfHiddenData } =
    await import('@gladoffice/pdf/headless')
  let found
  try {
    found = await inspectPdfHiddenData(bytes, password)
  } catch (err) {
    throw pdfLoadCliError(engineLoadError(err), password)
  }
  return {
    path,
    found,
    all: PDF_HIDDEN_CATEGORIES,
    defaults: PDF_HIDDEN_DEFAULTS,
    bytes,
    async clean(removed) {
      try {
        return await cleanPdfHiddenData(bytes, removed as PdfHiddenCategory[], password)
      } catch (err) {
        throw new CliError(EXIT.file, (err as Error).message, undefined, {
          reason: 'unsupported',
        })
      }
    },
  }
}

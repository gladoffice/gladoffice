// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean` of a PDF with the PDF editor's engine (docs/spec/pdf-agent.md,
// Command line and MCP: Hidden data): inspect lists every category; clean removes the
// properties only in this release.
import { engineLoadError, loadPdfium, pdfLoadCliError } from '../formats/pdf'
import { readInput } from '../fs'
import { CliError, EXIT } from '../result'
import type { HiddenSource } from './hidden-data-run'

export async function pdfHiddenSource(
  path: string,
  password: string | undefined,
): Promise<HiddenSource> {
  const bytes = readInput(path)
  await loadPdfium()
  const {
    PDF_CLEANABLE,
    PDF_HIDDEN_CATEGORIES,
    PDF_HIDDEN_DEFAULTS,
    cleanPdfProperties,
    inspectPdfHiddenData,
  } = await import('@gladoffice/pdf/headless')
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
    cleanable: {
      ids: PDF_CLEANABLE,
      why: 'in this release clean removes only the properties of a PDF (its Info and XMP): complete removal of comments, attachments and form data is not yet proven; remove them in the PDF editor',
    },
    defaults: PDF_HIDDEN_DEFAULTS,
    bytes,
    // always the whole rewrite, even when inspect found no properties
    async clean() {
      try {
        return await cleanPdfProperties(bytes, password)
      } catch (err) {
        throw new CliError(EXIT.file, (err as Error).message, undefined, {
          reason: 'unsupported',
        })
      }
    },
  }
}

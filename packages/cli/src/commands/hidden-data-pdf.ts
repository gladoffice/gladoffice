// SPDX-License-Identifier: Apache-2.0
// `inspect` of a PDF with the PDF editor's engine (docs/spec/pdf-agent.md, Command line and
// MCP: Hidden data); `clean` does not take a PDF yet.
import { engineLoadError, loadPdfium, pdfLoadCliError } from '../formats/pdf'
import { readInput } from '../fs'

export async function inspectPdf(path: string, password: string | undefined) {
  const bytes = readInput(path)
  await loadPdfium()
  const { inspectPdfHiddenData } = await import('@gladoffice/pdf/headless')
  try {
    return await inspectPdfHiddenData(bytes, password)
  } catch (err) {
    throw pdfLoadCliError(engineLoadError(err), password)
  }
}

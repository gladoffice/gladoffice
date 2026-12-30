// SPDX-License-Identifier: Apache-2.0
// svg_apply's importVector (docs/spec/svg-editor.md, Import of .ai and PDF; AI): File › Import
// Illustrator or PDF as an op, one page in place of the drawing. The surfaces put the file in
// as a data URL, as for importLottie, and hand over the reader: PDFium runs in the app's import
// worker, or in Node on the command line.
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { translate } from '../i18n'
import type { VectorImport } from '../io/vector-file'
import type { Imported } from './lottie-op'

/** the pages (0-based) of an .ai or PDF as drawings: the app's worker, or PDFium in Node */
export type VectorReader = (
  bytes: Uint8Array,
  name: string,
  pages: number[],
) => Promise<VectorImport>

/** the files the op takes */
export const VECTOR_FILES: readonly string[] = ['ai', 'pdf']

/** the drawing of each importVector op of `ops` (canonical, not yet checked), by its index */
export async function vectorBatch(
  ops: unknown[],
  read: VectorReader | undefined,
): Promise<Map<number, Imported>> {
  const imported = new Map<number, Imported>()
  for (const [index, raw] of ops.entries()) {
    const op = raw as { op?: unknown; file?: unknown; page?: unknown } | null
    if (op?.op !== 'importVector' || typeof op.file !== 'string') continue
    imported.set(index, await importOne(op.file, op.page, read))
  }
  return imported
}

async function importOne(file: string, page: unknown, read?: VectorReader): Promise<Imported> {
  if (!file.startsWith('data:'))
    return {
      error: `${file} cannot be read here: give "attachment:<index>" in the app, a file path on the command line`,
    }
  if (!read) return { error: 'importVector cannot read .ai or PDF files here' }
  const index = typeof page === 'number' && Number.isInteger(page) && page >= 1 ? page - 1 : 0
  try {
    const result = await read(dataUrlBytes(file), 'imported.pdf', [index])
    if ('error' in result) return { error: translate('en', result.error) }
    const [drawing] = result.drawings
    if (!drawing) return { error: `the file has no page ${index + 1}` }
    const { readSvgFile } = await import('../io/svg-file')
    return {
      project: readSvgFile(drawing.svg, drawing.name).project,
      warnings: result.notes.map((note) => translate('en', note.key, note.vars)),
    }
  } catch (error) {
    return { error: `the file cannot be imported: ${(error as Error).message}` }
  }
}

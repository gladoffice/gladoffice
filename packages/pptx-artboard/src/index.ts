// SPDX-License-Identifier: Apache-2.0
export { exportPptx, loadDataUrl, type ExportNotice, type LoadImage } from './export'
import type { ImportOptions } from './import'

export type { ImportOptions, ImportReport, ImportReportItem, PptxSource } from './import'
export { importPptxOffThread } from './import-off-thread'
export { compatReasons, type CompatCode, type CompatReason } from './compat'
export { savePptxOnto, type PptxBase } from './save'
export { decodeEmbeddedFont, type EmbeddedFont } from './embedded-fonts'
export { createPptxSaveWorker } from './workers'

/** The inline importer, loaded only when called. */
export async function importPptx(bytes: Uint8Array, options?: ImportOptions) {
  return (await import('./import')).importPptx(bytes, options)
}

// SPDX-License-Identifier: Apache-2.0
export { exportLosses, exportPptx, loadDataUrl, type ExportNotice, type LoadImage } from './export'
export {
  importPptx,
  type ImportOptions,
  type ImportReport,
  type ImportReportItem,
  type PptxSource,
} from './import'
export { importPptxOffThread, warmPptxImport } from './import-off-thread'
export { compatReasons, type CompatCode, type CompatReason } from './compat'
export { savePptxOnto, type PptxBase } from './save'
export { decodeEmbeddedFont, type EmbeddedFont } from './embedded-fonts'
export { createPptxSaveWorker } from './workers'

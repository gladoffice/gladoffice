// SPDX-License-Identifier: Apache-2.0
export { exportLosses, exportPptx, loadDataUrl, type ExportNotice, type LoadImage } from './export'
export {
  importPptx,
  type ImportOptions,
  type ImportReport,
  type ImportReportItem,
  type PptxSource,
} from './import'
export { writeNarration } from './narration'
export { runImportInline } from './import-jobs'
export { compatReasons, type CompatCode, type CompatReason } from './compat'
export { savePptxOnto, type PptxBase } from './save'
export { saverOnto } from './deck-saver'
export { decodeEmbeddedFont, type EmbeddedFont } from './embedded-fonts'

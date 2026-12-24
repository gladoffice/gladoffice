// SPDX-License-Identifier: Apache-2.0
// What the page needs to open a .pptx and to save onto it while the workers do the work. The
// rest of the package (index.ts) is large: the page loads it for an export, or when a worker
// cannot run (docs/spec/architecture.md, Artboard capabilities).
export { importPptxOffThread, warmPptxImport } from './import-off-thread'
export { createPptxSaveWorker } from './workers'
export { loadDataUrl } from './load-data-url'

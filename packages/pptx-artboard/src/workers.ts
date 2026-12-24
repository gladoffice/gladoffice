// SPDX-License-Identifier: Apache-2.0
// The PowerPoint save worker, created here so its entry stays in this package: a worker
// runs in a realm of its own, where the editor's capabilities are not registered. The
// design editor gets it through its `pptxOpen()` capability (docs/spec/architecture.md,
// Artboard capabilities).

/** Saving a deck onto its .pptx (docs/spec/pptx-mapping.md, Saving onto the original). */
export function createPptxSaveWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null
  try {
    return new Worker(new URL('./pptxSave.worker.ts', import.meta.url), {
      type: 'module',
      name: 'gladoffice-pptx-save',
    })
  } catch {
    return null
  }
}

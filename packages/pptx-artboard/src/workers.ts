// SPDX-License-Identifier: Apache-2.0
// The PowerPoint workers, created here so their entries stay in this package: a worker
// runs in a realm of its own, where the editor's capabilities are not registered. The
// design editor gets them through its `pptx()` capability (docs/spec/architecture.md,
// Artboard capabilities).

/**
 * A large compressed embedded font takes seconds to decode, and the editor frame shares
 * the tab's thread: decode in a worker (docs/spec/pptx-embedded-fonts.md).
 */
export function createFontDecodeWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null
  try {
    return new Worker(new URL('./fontDecode.worker.ts', import.meta.url), {
      type: 'module',
      name: 'gladoffice-font-decode',
    })
  } catch {
    return null
  }
}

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

// SPDX-License-Identifier: Apache-2.0
// The saves of one open deck, in the worker or on the page (docs/spec/pptx-mapping.md, One base).
import type { ArtboardDocument } from '@gladoffice/artboard/model'
import { exportLosses, type ExportNotice } from './export-paint'
import { savePptxOnto, type PptxBase, type SaveOptions } from './save'
import { same } from './save-compare'

/**
 * Saves each document onto `base`, the file as it was opened, so what Undo brings back still has
 * its XML and parts there. Such a save finds every loss since then; each is told once.
 */
export function saverOnto(base: PptxBase) {
  let last: { doc: ArtboardDocument; bytes: Uint8Array } | undefined
  const told: string[] = []
  // by what is lost, not by its slide, whose number changes when slides move
  const loss = (n: ExportNotice) => `${n.kind} ${n.element}`
  return async (doc: ArtboardDocument, options: SaveOptions) => {
    let fresh: ExportNotice[] = []
    // the same document again: a Save right after a recovery copy
    if (!last || !same(doc, last.doc)) {
      const { bytes, notice } = await savePptxOnto(doc, base, options)
      last = { doc, bytes }
      const known = [...told]
      fresh = notice.filter((n) => {
        const at = known.indexOf(loss(n))
        if (at >= 0) known.splice(at, 1)
        return at < 0
      })
      told.push(...fresh.map(loss))
    }
    const { lost, ...losses } = exportLosses(fresh)
    return { bytes: last.bytes, skipped: lost.length, ...losses }
  }
}

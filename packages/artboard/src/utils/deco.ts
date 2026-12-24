// SPDX-License-Identifier: Apache-2.0
// Decoration kinds for documents that came without them (docs/spec/template-semantics.md,
// Decoration inference): a PowerPoint deck when it is imported and a .glad file saved
// before kinds existed, when it is opened. Only confident kinds are filled; an element
// with a role or a kind keeps it, and an unsure one gets nothing.
import { DECO_CONFIDENT, inferDeco } from '../template-rules/infer-deco-core.mjs'
import type { ArtboardDocument, CanvasElement, DecoKind, OrnamentKind } from '../types'
import { hasPrint } from './sample'

/** fills `deco` (and `ornamentKind`) in place where the inference is sure; returns the count */
export function fillDeco(doc: ArtboardDocument): number {
  let filled = 0
  for (const page of doc.pages) {
    // it came after the kinds, and one written into it would pass for the user's edit
    if ([page, ...page.elements].some(hasPrint)) continue
    const found = inferDeco(page, { width: doc.width, height: page.height ?? doc.height })
    const visit = (els: CanvasElement[]) => {
      for (const el of els) {
        const r = found.get(el.id)
        if (r?.deco && r.confidence >= DECO_CONFIDENT && !el.role && el.deco === undefined) {
          el.deco = r.deco as DecoKind
          if (r.ornamentKind) el.ornamentKind = r.ornamentKind as OrnamentKind
          filled++
        }
        if (el.type === 'group') visit(el.children)
      }
    }
    visit(page.elements)
  }
  return filled
}

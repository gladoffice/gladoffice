// SPDX-License-Identifier: Apache-2.0
// Drawings Word does not show: wp:docPr hidden="1" (spec docs-word-fidelity 7).
import { topLevelDrawings } from '../parse-drawing-geometry'

const HIDDEN_DOCPR_RE = /<wp:docPr\b[^>]*\shidden="(?:1|true)"/

/** a w:drawing fragment whose own wp:docPr is hidden */
export function isHiddenDrawing(drawingXml: string): boolean {
  const docPr = /<wp:docPr\b[^>]*>/.exec(drawingXml)?.[0]
  return !!docPr && HIDDEN_DOCPR_RE.test(docPr)
}

/**
 * Paragraph XML for display detection with its hidden drawings removed (the
 * caller has already dropped mc:Fallback twins). Saving keeps the original.
 */
export function stripHiddenDrawings(xml: string): string {
  if (!xml.includes('hidden="') || !xml.includes('<wp:docPr')) return xml
  let out = xml
  for (const frag of topLevelDrawings(xml)) {
    if (isHiddenDrawing(frag)) out = out.replace(frag, '')
  }
  return out
}

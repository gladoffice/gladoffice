// SPDX-License-Identifier: Apache-2.0
// A document's writing direction for its layout (docs/spec/auto-layout.md, Principles 1): the
// language of its text, as the HTML export reads it, so the editor lays out a right-to-left
// page the way the export does.
import type { ArtboardDocument, CanvasElement } from '../types'
import { tableTexts } from '../utils/table'
import { documentLanguage } from '../../../templates/scripts/detect-lang.mjs'

/** the document's text, page by page, for its language */
export function documentText(doc: Pick<ArtboardDocument, 'pages'>): string {
  const out: string[] = []
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') out.push(el.text)
      if (el.type === 'group') visit(el.children)
      if (el.type === 'table') visit(tableTexts(el))
    }
  }
  for (const p of doc.pages) visit(p.elements)
  return out.join('\n')
}

let last: { text: string; rtl: boolean } | null = null

/** whether the document's text is in a right-to-left language (the last answer is kept) */
export function isRtlDocument(doc: Pick<ArtboardDocument, 'pages'>): boolean {
  const text = documentText(doc)
  if (last?.text !== text) last = { text, rtl: documentLanguage(text, 'en').dir === 'rtl' }
  return last.rtl
}

// SPDX-License-Identifier: Apache-2.0
// `slides check <deck.pptx>`: what the Slides editor's Check accessibility finds
// (docs/spec/document-accessibility.md, Part D), with the ids of `slides read`.
import { checkDeck } from '@gladoffice/artboard/agent/accessibility'
import { critiqueDesign } from '@gladoffice/artboard/agent/critic'
import type { CanvasElement } from '@gladoffice/artboard/model'
import {
  elementDurableId,
  elementSpid,
  slideDurableId,
  type OpenedPptx,
} from '@gladoffice/pptx-engine'
import { excerpt, type IssueDraft } from '../check'
import { cliLayouter } from './font-layouter'
import { ownIds } from './pptx'

export const DECK_CHECKS = [
  'slide titles: missing, or the same on two slides',
  'alternative text of pictures, charts and diagrams',
  'tables without a header row',
  'text of too little contrast (estimated)',
  'texts read in another order than they stand',
]

/** The groups around an element and the element, outermost first. */
function chainTo(els: CanvasElement[], id: string): CanvasElement[] {
  for (const el of els) {
    if (el.id === id) return [el]
    const inner = el.type === 'group' ? chainTo(el.children, id) : []
    if (inner.length) return [el, ...inner]
  }
  return []
}

export async function checkPptx(
  bytes: Uint8Array,
  opened: OpenedPptx,
  only: number | undefined,
  env: NodeJS.ProcessEnv,
): Promise<IssueDraft[]> {
  const { importPptx } = await import('@gladoffice/pptx-artboard/import')
  const { doc, source } = await importPptx(bytes)
  const pages = only === undefined ? undefined : [only]
  const issues = critiqueDesign(doc, { layouter: await cliLayouter(env), estimate: true, pages })
  ownIds(opened)
  return checkDeck(doc, issues)
    .filter(({ page }) => only === undefined || page === only)
    .map(({ rule, page, ids, message, text, fix }) => {
      const from = source.pages[doc.pages[page]!.id]
      const slide = opened.deck.slides.find((s) => s.path === from?.slide)
      // a shape's text is an element of its own here: the shape has the id
      const on = (id: string) => {
        const chain = chainTo(doc.pages[page]!.elements, id).reverse()
        for (const { id } of chain) {
          const spids = from?.elements[id]
          const el =
            Array.isArray(spids) &&
            slide?.elements.find((e) => spids.includes(elementSpid(e) ?? -1))
          if (el) return elementDurableId(el)
          const inner = from?.children?.[id]?.[0]
          if (inner !== undefined) return `e_${inner}`
        }
        return null
      }
      const at = [...new Set(ids.map(on).filter((id) => id !== null))]
      // what stands in a group is no target of `setTableStyle`
      const top = ids.length === 1 && Array.isArray(from?.elements[ids[0]!])
      return {
        code: rule,
        level: 'info' as const,
        accessibility: true as const,
        path: `slide[${page}]`,
        ...(at.length ? { ids: at } : {}),
        message,
        ...(text ? { context: excerpt(text, 80) } : {}),
        ...(fix && slide && top
          ? {
              suggest: {
                op: 'setTableStyle',
                target: { slide: slideDurableId(slide), el: at[0]! },
                firstRow: true,
              },
            }
          : {}),
      }
    })
}

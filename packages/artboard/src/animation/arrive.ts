// SPDX-License-Identifier: Apache-2.0
// Screen arrivals (docs/spec/motion.md, 9.12): an exported app is one HTML file a screen,
// so the transition a link plays travels with it, as a query the next screen reads.
import type { ArtboardDocument, CanvasElement } from '../types'
import { pageHeight } from '../utils/pages'
import { formOf } from './effects/transitions-b3'
import { playedTransition } from './keyframes'
import { documentSeed } from './random'

/** an element's box on its page, a group's children placed in their group */
function boxOf(els: readonly CanvasElement[], id: string, dx = 0, dy = 0): CanvasElement | null {
  for (const el of els) {
    if (el.id === id) return { ...el, x: el.x + dx, y: el.y + dy }
    if (el.type === 'group') {
      const inner = boxOf(el.children, id, dx + el.x, dy + el.y)
      if (inner) return inner
    }
  }
  return null
}

const pct = (n: number) => String(Math.round(Math.min(100, Math.max(0, n)) * 10) / 10)

/**
 * The query a link from screen `from` to screen `to` carries: `?tr=<form>&ms=<duration>`,
 * with `&box=<top>,<right>,<bottom>,<left>` (% of the next screen) when `container-transform`
 * grows from the tapped element `via`; '' when nothing plays. Going to a later screen plays
 * its transition; going back to an earlier one, the back form of the transition of the
 * screen being left (none without one).
 */
export function arrivalQuery(
  doc: Pick<ArtboardDocument, 'id' | 'template' | 'motion' | 'width' | 'height' | 'pages'>,
  from: number,
  to: number,
  via?: string,
): string {
  const back = to < from
  const own = doc.pages[back ? from : to]
  const tr = own?.transition
  if (!own || !tr || from === to) return ''
  const effect = playedTransition(tr.effect, `${documentSeed(doc)}:${own.id}`)
  const form = formOf(effect, tr.params ?? {}, back)
  if (!form) return ''
  let query = `?tr=${form}&ms=${Math.round(tr.duration)}`
  const el = via && form === 'container-transform' ? boxOf(doc.pages[from]!.elements, via) : null
  if (el) {
    const w = doc.width
    const h = pageHeight(doc, doc.pages[to])
    query += `&box=${[el.y / h, (w - el.x - el.width) / w, (h - el.y - el.height) / h, el.x / w]
      .map((n) => pct(n * 100))
      .join(',')}`
  }
  return query
}
